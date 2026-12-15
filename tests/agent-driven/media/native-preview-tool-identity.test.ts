/**
 * NL-011 · the native preview's tool identity.
 *
 * A preview is made by a browser and by an ffmpeg. WHICH ones is only knowable at the
 * boundary where the processes are actually started, so these cases exercise that
 * boundary — and the contract that carries what it learned — without rendering
 * anything and without starting a Host.
 *
 * The tools are small local shell scripts in temporary directories, laid out the way
 * Playwright lays a browser out, so the policy sees the same shapes it sees in a
 * render. Nothing here downloads, decodes, renders or touches the network.
 *
 * The rules under test are fail-closed:
 *
 *   - only a tool that was really launched is recorded;
 *   - a launch that failed is not a tool;
 *   - a tool that cannot be identified is not recorded at all;
 *   - two different executables of one kind leave that kind unbound — nobody is picked;
 *   - the file is read again at the end, and the record only stands when it is still
 *     the same file with the same bytes;
 *   - a receipt may carry no identity at all, and then it stays readable; but a
 *     receipt that carries one which is malformed, or which names a digest that is not
 *     the digest of its own preview part, is refused.
 */
import { afterEach, describe, expect, it } from "vitest";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

import { canonicalDigest } from "../../../src/host/creative/digest.js";
import { CreatedPreviewReceipts } from "../../../src/host/agent-driven/created-preview-receipts.js";
import { CreatedPreparedSourceStore } from "../../../src/host/agent-driven/created-prepared-source-store.js";
import { RevisionStore } from "../../../src/host/projects/revision-store.js";
import { parseNativeRenderTools } from "../../../src/host/render/native-renderer.js";
import { RENDER_PIN } from "../../../src/host/render/upstream-pin.js";
import {
  preparedPreviewRendererIdentityState,
  type PreparedPreviewReceiptV1,
} from "../../../src/contracts/prepared-preview.js";

const HASH = "a".repeat(64);
const OTHER_HASH = "b".repeat(64);
const PROJECT = "proj_identity";
const JOB = "job_identity";
const RUN = "run_identity";
const STEP = "step_identity";
const SOURCE = "c".repeat(64);
const PLAN = "d".repeat(64);
const RIGHTS = "e".repeat(64);

const directories: string[] = [];
afterEach(() => {
  while (directories.length > 0) rmSync(directories.pop()!, { recursive: true, force: true });
});

/** A directory of fake tools, laid out the way the renderer finds them. */
function toolDirectory(label: string, options: {
  readonly broken?: boolean;
  /** The browser's layout: Playwright 1.61.1's headless shell, or a directory that is not one. */
  readonly browserLayout?: "playwright-1228" | "not-playwright";
  /** The browser's file name, when the case is about a name that only looks like Playwright's. */
  readonly browserName?: string;
} = {}) {
  const root = mkdtempSync(join(tmpdir(), `nl011-tool-${label}-`));
  directories.push(root);
  const script = (name: string, body: string) => {
    const path = join(root, name);
    writeFileSync(path, body);
    chmodSync(path, 0o755);
    return path;
  };
  const ffmpeg = script("ffmpeg", options.broken === true ? "#!/nonexistent/interpreter\nexit 0\n" : "#!/bin/sh\nexit 0\n");
  // The substitute in the same directory that is never launched.
  const ffprobe = script("ffprobe", "#!/bin/sh\nexit 0\n");
  // Playwright 1.61.1 lays its headless shell out as
  // chromium_headless_shell-<rev>/chrome-headless-shell-linux64/chrome-headless-shell
  // (playwright-core 1.61.1: "linux-x64": ["chrome-headless-shell-linux64", "chrome-headless-shell"]).
  const browser = options.browserLayout === "playwright-1228"
    ? join(root, "chromium_headless_shell-1228", "chrome-headless-shell-linux64", options.browserName ?? "chrome-headless-shell")
    : options.browserLayout === "not-playwright"
      ? join(root, "not-a-browser-directory", options.browserName ?? "chrome-headless-shell")
      : join(root, "chromium_headless_shell-9999", "chrome-linux", "headless_shell");
  mkdirSync(dirname(browser), { recursive: true });
  writeFileSync(browser, "#!/bin/sh\nexit 0\n");
  chmodSync(browser, 0o755);
  return { root, ffmpeg, ffprobe, browser };
}

/**
 * Launch things in a child process that has the real policy installed, and report the
 * identities the policy observed there.
 */
async function observe(launches: string): Promise<{ tool: string; binary_path: string; binary_sha256: string }[]> {
  const policy = pathToFileURL(resolve("src/host/render/media-process-policy.mjs")).href;
  const code = `
    import {spawnSync} from 'node:child_process';
    import {writeFileSync} from 'node:fs';
    import {installMediaProcessPolicy, observedToolIdentities} from ${JSON.stringify(policy)};
    installMediaProcessPolicy();
    ${launches}
    console.log(JSON.stringify({identities: observedToolIdentities()}));
  `;
  const child = spawn(process.execPath, ["--input-type=module", "-e", code], { stdio: ["ignore", "pipe", "pipe"] });
  let stdout = "";
  let stderr = "";
  child.stdout!.on("data", (chunk) => { stdout += String(chunk); });
  child.stderr!.on("data", (chunk) => { stderr += String(chunk); });
  const exit = await new Promise<number | null>((done, reject) => {
    child.once("error", reject);
    child.once("close", done);
  });
  expect(exit, stderr).toBe(0);
  return (JSON.parse(stdout) as { identities: { tool: string; binary_path: string; binary_sha256: string }[] }).identities;
}

const digestOf = (path: string): string => createHash("sha256").update(readFileSync(path)).digest("hex");

describe.runIf(process.platform === "linux")("the tools a render really launched", () => {
  it("names the tool that ran and not the substitute that sits beside it", async () => {
    const tools = toolDirectory("used");
    const identities = await observe(
      `spawnSync("ffmpeg", ["-version"], {env: {...process.env, PATH: ${JSON.stringify(tools.root)}}});`,
    );
    expect(identities).toHaveLength(1);
    expect(identities[0]!.tool).toBe("ffmpeg");
    expect(identities[0]!.binary_path).toBe(tools.ffmpeg);
    expect(identities[0]!.binary_sha256).toBe(digestOf(tools.ffmpeg));
    // The ffprobe in the same directory was never launched, so it is not in the record.
    expect(identities.map((entry) => entry.binary_path)).not.toContain(tools.ffprobe);
  });

  it("resolves the command through the PATH OF THAT LAUNCH, not the PATH of the process", async () => {
    const first = toolDirectory("first");
    const second = toolDirectory("second");
    const identities = await observe(
      `spawnSync("ffmpeg", ["-version"], {env: {...process.env, PATH: ${JSON.stringify(first.root)}}});`,
    );
    expect(identities).toHaveLength(1);
    expect(identities[0]!.binary_path).toBe(first.ffmpeg);
    expect(identities[0]!.binary_path).not.toBe(second.ffmpeg);
  });

  it("records nothing when the launch failed", async () => {
    const tools = toolDirectory("broken", { broken: true });
    const identities = await observe(
      `spawnSync("ffmpeg", ["-version"], {env: {...process.env, PATH: ${JSON.stringify(tools.root)}}});`,
    );
    expect(identities).toEqual([]);
  });

  it("records one identity when the same tool was launched twice", async () => {
    const tools = toolDirectory("twice");
    const identities = await observe(
      `spawnSync("ffmpeg", ["-version"], {env: {...process.env, PATH: ${JSON.stringify(tools.root)}}});
       spawnSync("ffmpeg", ["-version"], {env: {...process.env, PATH: ${JSON.stringify(tools.root)}}});`,
    );
    expect(identities).toHaveLength(1);
    expect(identities[0]!.tool).toBe("ffmpeg");
  });

  it("leaves a kind unbound when it was launched as two different files", async () => {
    const first = toolDirectory("conflict-a");
    const second = toolDirectory("conflict-b");
    const identities = await observe(
      `spawnSync("ffmpeg", ["-version"], {env: {...process.env, PATH: ${JSON.stringify(first.root)}}});
       spawnSync(${JSON.stringify(second.ffmpeg)}, ["-version"]);`,
    );
    // Neither of them may be picked, and the browser — which did run — still stands.
    expect(identities.map((entry) => entry.tool)).not.toContain("ffmpeg");
  });

  it("names the browser that was launched, by the layout Playwright uses", async () => {
    const tools = toolDirectory("browser");
    const identities = await observe(`spawnSync(${JSON.stringify(tools.browser)}, ["--version"]);`);
    expect(identities).toHaveLength(1);
    expect(identities[0]!.tool).toBe("chromium");
    expect(identities[0]!.binary_path).toBe(tools.browser);
  });

  it("names the browser that was launched, by the layout Playwright 1.61.1 lays its headless shell out in", async () => {
    // The real layout is chromium_headless_shell-<rev>/chrome-headless-shell-linux64/
    // chrome-headless-shell — the file name is NOT "headless_shell".
    const tools = toolDirectory("browser-1228", { browserLayout: "playwright-1228" });
    const identities = await observe(`spawnSync(${JSON.stringify(tools.browser)}, ["--version"]);`);
    expect(identities).toHaveLength(1);
    expect(identities[0]!.tool).toBe("chromium");
    expect(identities[0]!.binary_path).toBe(tools.browser);
    expect(identities[0]!.binary_sha256).toBe(digestOf(tools.browser));
  });

  it("names no browser when that file name sits outside a Playwright browser directory", async () => {
    // The right name, the wrong directory: the strict directory rule still holds.
    const tools = toolDirectory("browser-wrong-dir", { browserLayout: "not-playwright" });
    const identities = await observe(`spawnSync(${JSON.stringify(tools.browser)}, ["--version"]);`);
    expect(identities).toEqual([]);
  });

  it("names no browser when only the file name looks like Playwright's", async () => {
    // A near-miss name inside a real Playwright directory is still not the browser.
    const tools = toolDirectory("browser-near-miss", {
      browserLayout: "playwright-1228",
      browserName: "chrome-headless-shell-lookalike",
    });
    const identities = await observe(`spawnSync(${JSON.stringify(tools.browser)}, ["--version"]);`);
    expect(identities).toEqual([]);
  });

  it("loses the identity when the binary changed while the render was running", async () => {
    const tools = toolDirectory("replaced");
    const identities = await observe(
      `spawnSync("ffmpeg", ["-version"], {env: {...process.env, PATH: ${JSON.stringify(tools.root)}}});
       writeFileSync(${JSON.stringify(tools.ffmpeg)}, "#!/bin/sh\\nexit 7\\n");`,
    );
    // The bytes that ran are not the bytes that are on disk now, so the file is not
    // identified: the record is empty rather than wrong.
    expect(identities).toEqual([]);
  });

  it("has no identity at all when nothing was launched — the cached shape", async () => {
    const identities = await observe("");
    expect(identities).toEqual([]);
  });
});

describe("the identity the renderer exposes", () => {
  it("accepts a well formed list", () => {
    expect(parseNativeRenderTools([{ tool: "ffmpeg", binary_path: "/usr/bin/ffmpeg", binary_sha256: HASH }]))
      .toEqual([{ tool: "ffmpeg", binary_path: "/usr/bin/ffmpeg", binary_sha256: HASH }]);
  });

  it("refuses a list it cannot believe, rather than believing part of it", () => {
    // A relative path is a command name, not a file.
    expect(parseNativeRenderTools([{ tool: "ffmpeg", binary_path: "ffmpeg", binary_sha256: HASH }])).toBeNull();
    expect(parseNativeRenderTools([{ tool: "ffmpeg", binary_path: "/usr/bin/ffmpeg", binary_sha256: "nope" }])).toBeNull();
    expect(parseNativeRenderTools([{ tool: "", binary_path: "/usr/bin/ffmpeg", binary_sha256: HASH }])).toBeNull();
    expect(parseNativeRenderTools([{ tool: "ffmpeg", binary_path: "/usr/bin/ffmpeg", binary_sha256: HASH }, { tool: "ffprobe" }])).toBeNull();
    expect(parseNativeRenderTools("tools")).toBeNull();
    expect(parseNativeRenderTools(undefined)).toBeNull();
  });

  it("an empty list is no identity", () => {
    expect(parseNativeRenderTools([])).toEqual([]);
  });
});

describe("the identity in a receipt", () => {
  const previewPart = {
    slot: "preview" as const,
    object_id: `obj_${"1".repeat(32)}`,
    content_type: "video/mp4",
    bytes: 10,
    sha256: HASH,
    media_facts: { kind: "video" as const, fps: { num: 30, den: 1 }, frame_count: 30 },
  };
  const receiptWith = (identity?: unknown) => ({
    format: "narralens.prepared-preview-receipt@1" as const,
    project_id: PROJECT,
    run_id: RUN,
    plan_version: 1 as const,
    step_id: STEP,
    execution_attempt: 1,
    prepared_job_id: JOB,
    prepared_source_id: "psrc_identity",
    source_digest: SOURCE,
    plan_digest: PLAN,
    rights_digest: RIGHTS,
    producer_attempt: 1,
    fps: { num: 30, den: 1 },
    frame_count: 30,
    parts: [previewPart],
    ...(identity === undefined ? {} : { renderer_identity: identity }),
  });
  const tools = [{ tool: "ffmpeg", binary_path: "/usr/bin/ffmpeg", binary_sha256: HASH }];

  it("a receipt with no identity is the compatible case", () => {
    expect(preparedPreviewRendererIdentityState(receiptWith())).toBe("ABSENT");
  });

  it("a receipt whose identity belongs to its own preview is usable", () => {
    expect(preparedPreviewRendererIdentityState(receiptWith({ artifact_sha256: HASH, tools }))).toBe("VALID");
  });

  it("an identity that names another artifact is refused", () => {
    expect(preparedPreviewRendererIdentityState(receiptWith({ artifact_sha256: OTHER_HASH, tools }))).toBe("INVALID");
  });

  it("the same tool twice is refused: two entries are not two tools", () => {
    expect(preparedPreviewRendererIdentityState(receiptWith({
      artifact_sha256: HASH,
      tools: [
        { tool: "ffmpeg", binary_path: "/usr/bin/ffmpeg", binary_sha256: HASH },
        { tool: "ffmpeg", binary_path: "/usr/local/bin/ffmpeg", binary_sha256: OTHER_HASH },
      ],
    }))).toBe("INVALID");
  });

  it("an illegal shape is refused", () => {
    expect(preparedPreviewRendererIdentityState(receiptWith({ artifact_sha256: HASH, tools: "ffmpeg" }))).toBe("INVALID");
    expect(preparedPreviewRendererIdentityState(receiptWith({ artifact_sha256: HASH, tools: [] }))).toBe("INVALID");
    expect(preparedPreviewRendererIdentityState(receiptWith({ artifact_sha256: HASH, tools: [{ tool: "ffmpeg", binary_path: "ffmpeg", binary_sha256: HASH }] }))).toBe("INVALID");
    expect(preparedPreviewRendererIdentityState(receiptWith({ artifact_sha256: HASH, tools: [{ tool: "ffmpeg", binary_path: "/usr/bin/ffmpeg", binary_sha256: "nope" }] }))).toBe("INVALID");
    expect(preparedPreviewRendererIdentityState(receiptWith({ artifact_sha256: "nope", tools }))).toBe("INVALID");
  });

  it("the identity is inside the canonical receipt digest, so it cannot be added or taken away", () => {
    const without = receiptWith();
    const with_ = receiptWith({ artifact_sha256: HASH, tools });
    expect(canonicalDigest(with_)).not.toBe(canonicalDigest(without));
  });
});

describe("the receipt store", () => {
  /** A real store over a real database, with the chain the receipt is bound to. */
  function store() {
    const revisions = new RevisionStore(":memory:");
    const db = revisions.compose((connection) => connection);
    db.exec(`CREATE TABLE IF NOT EXISTS created_task_prepared(
      job_id TEXT PRIMARY KEY, stage_token TEXT NOT NULL, fact_json TEXT NOT NULL, fact_digest TEXT NOT NULL,
      lease_owner TEXT NOT NULL, lease_attempt INTEGER NOT NULL, prepared_at TEXT NOT NULL);`);
    const fact = { source_digest: SOURCE, plan_digest: PLAN, rights_digest: RIGHTS };
    const factDigest = canonicalDigest(fact);
    const prepared = new CreatedPreparedSourceStore(revisions);
    const mapping = prepared.register({
      project_id: PROJECT,
      job_id: JOB,
      request_digest: HASH,
      fact_digest: factDigest,
      execution: { run_id: RUN, plan_version: 1, step_id: STEP, attempt: 1, input_digest: HASH, run_scope_digest: HASH, authorization_id: "auth_identity" },
      base_revision: 1,
      source_digest: SOURCE,
      plan_sha256: PLAN,
      rights_digest: RIGHTS,
      frame_count: 30,
      fps_numerator: 30,
      fps_denominator: 1,
      stage_root: "/tmp/nl011-identity-stage",
      roots: ["film.html"],
      files: [{ relative_path: "film.html", bytes: 1, sha256: HASH }],
    });
    db.prepare(`INSERT INTO job(job_id,project_id,kind,payload_digest,state,created_at,updated_at,terminal_reason)
      VALUES(?,?,?,?,?,?,?,?)`).run(JOB, PROJECT, "render", HASH, "succeeded", new Date().toISOString(), new Date().toISOString(), "SOURCE_ONLY");
    db.prepare(`INSERT INTO created_task_prepared(job_id,stage_token,fact_json,fact_digest,lease_owner,lease_attempt,prepared_at)
      VALUES(?,?,?,?,?,?,?)`).run(JOB, "stage_identity", JSON.stringify(fact), factDigest, "owner_identity", 1, new Date().toISOString());
    return { receipts: new CreatedPreviewReceipts(revisions), db, prepared_source_id: mapping.prepared_source_id };
  }

  const parts = [
    { slot: "preview" as const, object_id: `obj_${"1".repeat(32)}`, content_type: "video/mp4", bytes: 10, sha256: HASH, media_facts: { kind: "video" as const, fps: { num: 30, den: 1 }, frame_count: 30 } },
    { slot: "narration" as const, object_id: `obj_${"2".repeat(32)}`, content_type: "audio/mp4", bytes: 10, sha256: HASH, media_facts: { kind: "audio" as const, sample_rate: 48000, sample_count: 48000, channels: 2 } },
    { slot: "subtitles" as const, object_id: `obj_${"3".repeat(32)}`, content_type: "text/vtt", bytes: 10, sha256: HASH, media_facts: { kind: "text" as const } },
    { slot: "shot_summary" as const, object_id: `obj_${"4".repeat(32)}`, content_type: "application/json", bytes: 10, sha256: HASH, media_facts: { kind: "json" as const } },
    { slot: "rights_quality" as const, object_id: `obj_${"5".repeat(32)}`, content_type: "application/json", bytes: 10, sha256: HASH, media_facts: { kind: "json" as const } },
  ];
  const content = (prepared_source_id: string) => ({
    format: "narralens.prepared-preview-receipt@1" as const,
    project_id: PROJECT,
    run_id: RUN,
    plan_version: 1 as const,
    step_id: STEP,
    execution_attempt: 1,
    prepared_job_id: JOB,
    prepared_source_id,
    source_digest: SOURCE,
    plan_digest: PLAN,
    rights_digest: RIGHTS,
    producer_attempt: 1,
    fps: { num: 30, den: 1 },
    frame_count: 30,
    parts,
  });
  const withIdentity = (base: ReturnType<typeof content>, identity: unknown) => ({ ...base, renderer_identity: identity });

  it("an OLD receipt without the identity still reads back", () => {
    const { receipts, prepared_source_id } = store();
    const base = content(prepared_source_id);
    const receipt = { ...base, receipt_digest: canonicalDigest(base) } as PreparedPreviewReceiptV1;
    receipts.record(receipt);
    const read = receipts.read(receipt.prepared_source_id);
    expect(read).toBeDefined();
    expect(read!.renderer_identity).toBeUndefined();
  });

  it("a receipt with a usable identity reads back with it", () => {
    const { receipts, prepared_source_id } = store();
    const identity = { artifact_sha256: HASH, tools: [{ tool: "ffmpeg", binary_path: "/usr/bin/ffmpeg", binary_sha256: HASH }] };
    const base = withIdentity(content(prepared_source_id), identity);
    const receipt = { ...base, receipt_digest: canonicalDigest(base) } as PreparedPreviewReceiptV1;
    receipts.record(receipt);
    const read = receipts.read(receipt.prepared_source_id);
    expect(read!.renderer_identity).toEqual(identity);
  });

  it("refuses a receipt whose identity was not covered by its digest", () => {
    const { receipts, prepared_source_id } = store();
    const identity = { artifact_sha256: HASH, tools: [{ tool: "ffmpeg", binary_path: "/usr/bin/ffmpeg", binary_sha256: HASH }] };
    const base = content(prepared_source_id);
    // The digest is the one of the receipt WITHOUT the identity: the identity was added
    // after the fact, and the digest is what says so.
    const receipt = { ...withIdentity(base, identity), receipt_digest: canonicalDigest(base) } as PreparedPreviewReceiptV1;
    expect(() => receipts.record(receipt)).toThrow();
  });

  it("refuses a receipt whose identity names the same tool twice", () => {
    const { receipts, prepared_source_id } = store();
    const identity = {
      artifact_sha256: HASH,
      tools: [
        { tool: "ffmpeg", binary_path: "/usr/bin/ffmpeg", binary_sha256: HASH },
        { tool: "ffmpeg", binary_path: "/usr/local/bin/ffmpeg", binary_sha256: OTHER_HASH },
      ],
    };
    const base = withIdentity(content(prepared_source_id), identity);
    const receipt = { ...base, receipt_digest: canonicalDigest(base) } as PreparedPreviewReceiptV1;
    expect(() => receipts.record(receipt)).toThrow();
  });

  it("refuses a receipt whose identity names another artifact", () => {
    const { receipts, prepared_source_id } = store();
    const identity = { artifact_sha256: OTHER_HASH, tools: [{ tool: "ffmpeg", binary_path: "/usr/bin/ffmpeg", binary_sha256: HASH }] };
    const base = withIdentity(content(prepared_source_id), identity);
    const receipt = { ...base, receipt_digest: canonicalDigest(base) } as PreparedPreviewReceiptV1;
    expect(() => receipts.record(receipt)).toThrow();
  });

  it("refuses a receipt whose identity has an illegal shape", () => {
    const { receipts, prepared_source_id } = store();
    const identity = { artifact_sha256: HASH, tools: [{ tool: "ffmpeg", binary_path: "ffmpeg", binary_sha256: HASH }] };
    const base = withIdentity(content(prepared_source_id), identity);
    const receipt = { ...base, receipt_digest: canonicalDigest(base) } as PreparedPreviewReceiptV1;
    expect(() => receipts.record(receipt)).toThrow();
  });
});

describe("the render pin", () => {
  it("still names the worker and the policy that are on disk", () => {
    const sha = (relative: string) => createHash("sha256")
      .update(readFileSync(resolve(relative)))
      .digest("hex");
    expect(RENDER_PIN.worker_sha256).toBe(sha("src/host/render/openfilm-render-worker.mjs"));
    expect(RENDER_PIN.guard_module_sha256["src/host/render/media-process-policy.mjs"])
      .toBe(sha("src/host/render/media-process-policy.mjs"));
  });
});
