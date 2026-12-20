/**
 * NL-020 · 跨终端自动剪辑 Skill 的只读能力发现与预检用例。
 *
 * 全部为内存与临时目录事实：不写工程、不创建作业、不触网、不改任何原片或既有交付。
 * 夹具素材是标注 TEST_FIXTURE 的文本小文件，不是真实原料，也不代表任何真实素材已验证。
 */

import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import {
  discoverCapabilities,
  findCapability,
  isLoopbackUrl,
  type BinaryProbe,
  type CapabilityReport,
} from "../../skills/narralens/auto-edit/capability-discovery.js";
import {
  writeFixture,
  type FixtureResult,
} from "../../skills/narralens/auto-edit/evidence-scenarios.js";
import {
  checkResumeConsistency,
  directoryDigest,
  inferTaskType,
  parseAutoEditRequest,
  preflightAutoEdit,
  requestFingerprint,
  scanSourceDirectory,
  toWindowsPath,
  type AutoEditRequest,
} from "../../skills/narralens/auto-edit/preflight.js";
import { exposedToolNames, unexposedRoutes } from "../../skills/narralens-lib/lib/agent-registry.js";
import { PINNED_UPSTREAM_SHA } from "../../src/adapters/openmontage/upstream-readonly-reader.js";

const REPO_ROOT = fileURLToPath(new URL("../..", import.meta.url));
const UNAVAILABLE_PROBE: BinaryProbe = async () => ({ ok: false, version: null, detail: "用例模拟：工具缺失" });

let workspace = "";
let report: CapabilityReport;
let authorized: FixtureResult;
let unauthorized: FixtureResult;

function baseRequest(fixture: FixtureResult): AutoEditRequest {
  return {
    source_dir: fixture.root,
    goal: "把这批旅行素材剪成 90 秒横片，保留现场声",
    allowed_roots: [workspace],
    write_roots: [resolve(workspace, "out")],
    index_path: fixture.index_path,
    authorizations: fixture.grants,
  };
}

beforeAll(async () => {
  workspace = await mkdtemp(resolve(tmpdir(), "nl020-"));
  report = await discoverCapabilities({ repoRoot: REPO_ROOT });
  authorized = await writeFixture(resolve(workspace, "authorized"), [
    { relative_path: "a.mp4", content: "NL020-TEST-A", rights: "UNKNOWN", origin_label: "TEST_FIXTURE" },
    { relative_path: "nested/b.wav", content: "NL020-TEST-B", rights: "recorded", origin_label: "TEST_FIXTURE" },
  ]);
  unauthorized = await writeFixture(resolve(workspace, "unauthorized"), [
    { relative_path: "c.mp4", content: "NL020-TEST-C", rights: "UNKNOWN", origin_label: "TEST_FIXTURE" },
  ]);
}, 120_000);

afterAll(async () => {
  if (workspace !== "") await rm(workspace, { recursive: true, force: true });
});

describe("能力发现", () => {
  it("只读且不触网，并给出入口、版本与证据", () => {
    expect(report.schema).toBe("narralens.auto_edit.capability_report@1");
    expect(report.read_only).toBe(true);
    expect(report.network_access).toBe(false);
    expect(report.paid_calls).toBe(false);
    expect(report.mcp.entry_sha256).toMatch(/^[a-f0-9]{64}$/u);
    expect(report.mcp.registry_sha256).toMatch(/^[a-f0-9]{64}$/u);
    expect(report.mcp.registry_version).toBe("cp-a0-r4");
    expect(report.host.reachability).toBe("not_probed");
    expect(report.gaps.some((item) => item.code === "HOST_LIVENESS_NOT_PROBED")).toBe(true);
  });

  it("MCP 工具与不可调用路由都来自冻结注册表", () => {
    expect(report.mcp.tool_count).toBe(exposedToolNames().length);
    expect(report.mcp.unexposed_route_count).toBe(unexposedRoutes().length);
    const confirm = findCapability(report, "trusted_route:intake.confirm");
    expect(confirm).not.toBeNull();
    expect(confirm?.callable).toBe(false);
    expect(confirm?.availability).toBe("unavailable");
    const contextRead = findCapability(report, "mcp_tool:narralens_context_read");
    expect(contextRead?.callable).toBe(true);
  });

  it("上游六条管线按固定 SHA 只读读出，版本漂移与脏树会变成缺口", () => {
    expect(report.upstream.observed_sha).toBe(PINNED_UPSTREAM_SHA);
    expect(report.upstream.tree_dirty).toBe(false);
    expect(report.upstream.pipeline_count).toBe(6);
    expect(findCapability(report, "upstream_pipeline:documentary-montage")?.availability).toBe("available");
  });

  it("缺本地工具时只给可恢复缺口，不静默替代", async () => {
    const degraded = await discoverCapabilities({ repoRoot: REPO_ROOT, probeBinary: UNAVAILABLE_PROBE, readUpstream: false });
    expect(findCapability(degraded, "local_binary:ffprobe")?.availability).toBe("unavailable");
    expect(degraded.gaps.filter((item) => item.code === "LOCAL_BINARY_UNAVAILABLE").length).toBe(5);
    expect(degraded.gaps.every((item) => item.recovery.length > 0)).toBe(true);
  });

  it("上游读取工具不可用时返回缺口而不是抛错或外发", async () => {
    const offline = await discoverCapabilities({
      repoRoot: REPO_ROOT,
      pythonExecutable: "python3-nl020-missing",
      probeBinary: UNAVAILABLE_PROBE,
    });
    expect(offline.upstream.ok).toBe(false);
    expect(offline.upstream.pipeline_count).toBe(0);
    expect(offline.gaps.some((item) => item.code.startsWith("UPSTREAM_"))).toBe(true);
  });

  it("非回环 Host 地址被判为缺口，且本模块从不连接", async () => {
    const remote = await discoverCapabilities({ repoRoot: REPO_ROOT, readUpstream: false, hostUrl: "http://example.com:4173" });
    expect(remote.host.loopback).toBe(false);
    expect(remote.gaps.some((item) => item.code === "HOST_URL_NOT_LOOPBACK")).toBe(true);
    expect(isLoopbackUrl("http://127.0.0.1:4173")).toBe(true);
    expect(isLoopbackUrl("http://localhost:4173")).toBe(true);
    expect(isLoopbackUrl("http://10.0.0.5:4173")).toBe(false);
  });
});

describe("参数与目标", () => {
  it("未知字段与缺项一律拒绝", () => {
    const unknown = parseAutoEditRequest({ ...baseRequest(authorized), unexpected_field: true });
    expect(unknown.ok).toBe(false);
    const missing = parseAutoEditRequest({ source_dir: authorized.root });
    expect(missing.ok).toBe(false);
    const badTask = parseAutoEditRequest({ ...baseRequest(authorized), task_type: "not-a-task" });
    expect(badTask.ok).toBe(false);
    const ok = parseAutoEditRequest(baseRequest(authorized));
    expect(ok.ok).toBe(true);
  });

  it("目标推断不猜测：多命中或零命中都要求人指定", () => {
    expect(inferTaskType("把这批旅行素材剪成横片")).toEqual({ ok: true, task_type: "travel_food" });
    const ambiguous = inferTaskType("旅行素材加旁白");
    expect(ambiguous.ok).toBe(false);
    const unknown = inferTaskType("随便剪剪");
    expect(unknown.ok).toBe(false);
  });
});

describe("预检正例", () => {
  it("已授权素材可以进入计划，且从不创建作业、不写工程", async () => {
    const result = await preflightAutoEdit(baseRequest(authorized), { repoRoot: REPO_ROOT, report });
    expect(result.decision).toBe("proceed");
    expect(result.creates_job).toBe(false);
    expect(result.writes_formal_project).toBe(false);
    expect(result.side_effects).toBe("none");
    expect(result.task_type).toBe("travel_food");
    expect(result.task_type_source).toBe("inferred");
    expect(result.usable_source_count).toBe(2);
    expect(result.sources.every((item) => item.digest_verified)).toBe(true);
    expect(result.capabilities_used).toContain("upstream_pipeline:documentary-montage");
  });

  it("五步计划齐全，执行与局改因 trusted_ui 标为阻塞", async () => {
    const result = await preflightAutoEdit(baseRequest(authorized), { repoRoot: REPO_ROOT, report });
    expect(result.next_actions.map((item) => item.step)).toEqual(["预检", "执行", "恢复", "局改", "交付"]);
    const execute = result.next_actions.find((item) => item.step === "执行");
    const localEdit = result.next_actions.find((item) => item.step === "局改");
    expect(execute?.blocked).toBe(true);
    expect(localEdit?.blocked).toBe(true);
    expect(result.next_actions.find((item) => item.step === "预检")?.blocked).toBe(false);
  });
});

describe("预检负例", () => {
  it("未知能力被拒绝，不做静默替代", async () => {
    const result = await preflightAutoEdit(
      { ...baseRequest(authorized), required_capabilities: ["mcp_tool:narralens_does_not_exist"] },
      { repoRoot: REPO_ROOT, report },
    );
    expect(result.decision).toBe("refuse");
    expect(result.gaps.some((item) => item.code === "CAPABILITY_UNKNOWN")).toBe(true);
  });

  it("trusted_ui 路由不可由 Agent 调用", async () => {
    const result = await preflightAutoEdit(
      { ...baseRequest(authorized), required_capabilities: ["trusted_route:review.decide"] },
      { repoRoot: REPO_ROOT, report },
    );
    expect(result.decision).toBe("refuse");
    expect(result.gaps.some((item) => item.code === "CAPABILITY_NOT_CALLABLE")).toBe(true);
  });

  it("权利 UNKNOWN 且无授权时 fail closed", async () => {
    const result = await preflightAutoEdit(
      {
        source_dir: unauthorized.root,
        goal: "把这批旅行素材剪成 90 秒横片",
        allowed_roots: [workspace],
        write_roots: [resolve(workspace, "out")],
        index_path: unauthorized.index_path,
      },
      { repoRoot: REPO_ROOT, report },
    );
    expect(result.decision).toBe("refuse");
    expect(result.usable_source_count).toBe(0);
    expect(result.gaps.some((item) => item.code === "RIGHTS_UNKNOWN_NOT_AUTHORIZED")).toBe(true);
  });

  it("授权绑定的摘要与源不一致时不得沿用旧授权", async () => {
    const tampered = authorized.grants.map((grant, index) => (index === 0 ? { ...grant, sha256: "0".repeat(64) } : grant));
    const result = await preflightAutoEdit(
      { ...baseRequest(authorized), authorizations: tampered },
      { repoRoot: REPO_ROOT, report },
    );
    expect(result.sources.some((item) => item.reason?.includes("AUTHORIZATION_DIGEST_MISMATCH") === true)).toBe(true);
    expect(result.decision).toBe("degraded");
  });

  it("源文件变化后索引与授权同时失效", async () => {
    const root = resolve(workspace, "mutated");
    const fixture = await writeFixture(root, [
      { relative_path: "d.mp4", content: "NL020-TEST-D", rights: "UNKNOWN", origin_label: "TEST_FIXTURE" },
    ]);
    await writeFile(resolve(fixture.root, "d.mp4"), "NL020-TEST-D-CHANGED", "utf8");
    const result = await preflightAutoEdit(
      {
        source_dir: fixture.root,
        goal: "把这批旅行素材剪成 90 秒横片",
        allowed_roots: [workspace],
        write_roots: [resolve(workspace, "out")],
        index_path: fixture.index_path,
        authorizations: fixture.grants,
      },
      { repoRoot: REPO_ROOT, report },
    );
    expect(result.decision).toBe("refuse");
    expect(result.gaps.some((item) => item.code === "SOURCE_DIGEST_MISMATCH")).toBe(true);
  });

  it("非真实素材没有显式授权时被隔离", async () => {
    const result = await preflightAutoEdit(
      { ...baseRequest(authorized), authorizations: [] },
      { repoRoot: REPO_ROOT, report },
    );
    expect(result.decision).toBe("refuse");
    expect(result.sources.every((item) => item.usable === false)).toBe(true);
  });

  it("越界路径被拒绝", async () => {
    const result = await preflightAutoEdit(
      { ...baseRequest(authorized), allowed_roots: [resolve(workspace, "elsewhere")] },
      { repoRoot: REPO_ROOT, report },
    );
    expect(result.decision).toBe("refuse");
    expect(result.gaps.some((item) => item.code === "SOURCE_DIR_OUT_OF_SCOPE")).toBe(true);
  });

  it("写入范围落在受保护路径或原料目录内被拒绝", async () => {
    const protectedPath = await preflightAutoEdit(
      { ...baseRequest(authorized), write_roots: [resolve(REPO_ROOT, "src", "host")] },
      { repoRoot: REPO_ROOT, report },
    );
    expect(protectedPath.decision).toBe("refuse");
    expect(protectedPath.gaps.some((item) => item.code === "WRITE_SCOPE_INVALID")).toBe(true);

    const overSource = await preflightAutoEdit(
      { ...baseRequest(authorized), write_roots: [authorized.root] },
      { repoRoot: REPO_ROOT, report },
    );
    expect(overSource.decision).toBe("refuse");
    expect(overSource.gaps.some((item) => item.code === "WRITE_SCOPE_INVALID")).toBe(true);
  });

  it("请求正式写入或建作业一律被拒绝", async () => {
    const result = await preflightAutoEdit(
      { ...baseRequest(authorized), create_job_requested: true, formal_write_requested: true },
      { repoRoot: REPO_ROOT, report },
    );
    expect(result.decision).toBe("refuse");
    expect(result.gaps.some((item) => item.code === "FORMAL_WRITE_BLOCKED")).toBe(true);
    expect(result.creates_job).toBe(false);
  });

  it("清点超限时拒绝继续，不在未清点完的情况下放行", async () => {
    const result = await preflightAutoEdit(baseRequest(authorized), { repoRoot: REPO_ROOT, report, maxEntries: 1 });
    expect(result.decision).toBe("refuse");
    expect(result.gaps.some((item) => item.code === "SOURCE_SCAN_TRUNCATED")).toBe(true);
  });
});

describe("降级与恢复", () => {
  it("部分素材缺授权时只隔离缺项，其余照常", async () => {
    const result = await preflightAutoEdit(
      { ...baseRequest(authorized), authorizations: authorized.grants.slice(0, 1) },
      { repoRoot: REPO_ROOT, report },
    );
    expect(result.decision).toBe("degraded");
    expect(result.usable_source_count).toBe(1);
    expect(result.gaps.some((item) => item.code === "SOURCES_ISOLATED")).toBe(true);
  });

  it("缺工具时降级为离线候选，不外发不下载不付费", async () => {
    const degradedReport = await discoverCapabilities({ repoRoot: REPO_ROOT, probeBinary: UNAVAILABLE_PROBE, readUpstream: false });
    const result = await preflightAutoEdit(baseRequest(authorized), { repoRoot: REPO_ROOT, report: degradedReport });
    expect(result.decision).toBe("degraded");
    expect(result.gaps.some((item) => item.code === "TOOL_UNAVAILABLE")).toBe(true);
    expect(result.side_effects).toBe("none");
  });

  it("重复请求只恢复既有作业，不重复创建", async () => {
    const first = await preflightAutoEdit(baseRequest(authorized), { repoRoot: REPO_ROOT, report });
    const second = await preflightAutoEdit(
      {
        ...baseRequest(authorized),
        prior_requests: [
          {
            fingerprint: first.request_fingerprint,
            project_id: "prj_nl020_test",
            revision: "rev_1",
            run_id: "run_nl020_test",
            job_id: "job_nl020_test",
            last_successful_step: "预检",
          },
        ],
      },
      { repoRoot: REPO_ROOT, report },
    );
    expect(second.decision).toBe("resume");
    expect(second.creates_job).toBe(false);
    expect(second.resume_of?.job_id).toBe("job_nl020_test");
    expect(second.gaps.some((item) => item.code === "DUPLICATE_REQUEST")).toBe(true);
  });

  it("目标或素材不同则指纹不同，不会误判为重复", () => {
    const base = {
      source_dir: authorized.root,
      goal: "把这批旅行素材剪成 90 秒横片",
      task_type: "travel_food" as const,
      write_roots: [resolve(workspace, "out")],
      index_sha256: authorized.index_sha256,
      authorization_digests: [],
    };
    const other = requestFingerprint({ ...base, goal: "把这批旅行素材剪成 60 秒横片" });
    expect(requestFingerprint(base)).not.toBe(other);
  });

  it("恢复前必须读回项目、修订与作业，全部一致才恢复", () => {
    const expected = {
      project_id: "prj_nl020_test",
      revision: "rev_1",
      run_id: "run_nl020_test",
      job_id: "job_nl020_test",
      source_digests: { src_a: "a".repeat(64) },
    };
    expect(checkResumeConsistency(expected, { ...expected }).consistent).toBe(true);
    const stale = checkResumeConsistency(expected, { ...expected, revision: "rev_2" });
    expect(stale.consistent).toBe(false);
    expect(stale.gap?.code).toBe("RESUME_STATE_MISMATCH");
    const otherSource = checkResumeConsistency(expected, {
      ...expected,
      source_digests: { src_a: "b".repeat(64) },
    });
    expect(otherSource.consistent).toBe(false);
  });
});

describe("只读与边界", () => {
  it("预检前后原料目录摘要一致，且不新增文件", async () => {
    const before = await directoryDigest(authorized.root);
    await preflightAutoEdit(baseRequest(authorized), { repoRoot: REPO_ROOT, report });
    const after = await directoryDigest(authorized.root);
    expect(after).toBe(before);
  });

  it("被排除的目录不遍历，符号链接不跟随", async () => {
    const root = resolve(workspace, "scoped");
    await mkdir(resolve(root, "private"), { recursive: true });
    await writeFile(resolve(root, "private", "secret.mp4"), "NL020-TEST-SECRET", "utf8");
    await writeFile(resolve(root, "kept.mp4"), "NL020-TEST-KEPT", "utf8");
    await symlink(resolve(workspace, "authorized", "a.mp4"), resolve(root, "link.mp4"));
    const scan = await scanSourceDirectory(root, { excludedNames: ["private"] });
    const kinds = new Map(scan.entries.map((entry) => [entry.relative_path, entry.kind]));
    expect(kinds.get("private")).toBe("excluded");
    expect(kinds.has("private/secret.mp4")).toBe(false);
    expect(kinds.get("kept.mp4")).toBe("media");
    expect(kinds.get("link.mp4")).toBe("symlink");
  });

  it("Windows 交接路径只转换 /mnt/c 挂载", () => {
    expect(toWindowsPath("/mnt/c/workSpace/videoWorkLine/Narralens")).toBe("C:\\workSpace\\videoWorkLine\\Narralens");
    expect(toWindowsPath("/home/user/x")).toBeNull();
  });
});

describe("写入根的链接与未建子目录", () => {
  it("祖先是符号链接时拒绝，即使 resolve 后看似在授权范围内", async () => {
    const realDir = resolve(workspace, "real-out");
    await mkdir(resolve(realDir, "child"), { recursive: true });
    const linkDir = resolve(workspace, "link-out");
    await symlink(realDir, linkDir);
    const result = await preflightAutoEdit(
      { ...baseRequest(authorized), write_roots: [resolve(linkDir, "child")] },
      { repoRoot: REPO_ROOT, report },
    );
    expect(result.decision).toBe("refuse");
    const problem = result.gaps.find((item) => item.code === "WRITE_SCOPE_INVALID");
    expect(problem?.detail).toContain("符号链接");
  });

  it("写入根本身是符号链接时拒绝", async () => {
    const linkDir = resolve(workspace, "link-self");
    await mkdir(resolve(workspace, "real-self"), { recursive: true });
    await symlink(resolve(workspace, "real-self"), linkDir);
    const result = await preflightAutoEdit(
      { ...baseRequest(authorized), write_roots: [linkDir] },
      { repoRoot: REPO_ROOT, report },
    );
    expect(result.decision).toBe("refuse");
    expect(result.gaps.some((item) => item.code === "WRITE_SCOPE_INVALID")).toBe(true);
  });

  it("祖先为普通文件时拒绝", async () => {
    const filePath = resolve(workspace, "plain.txt");
    await writeFile(filePath, "NL020-TEST-NOT-A-DIR", "utf8");
    const result = await preflightAutoEdit(
      { ...baseRequest(authorized), write_roots: [resolve(filePath, "out")] },
      { repoRoot: REPO_ROOT, report },
    );
    expect(result.decision).toBe("refuse");
    expect(result.gaps.some((item) => item.code === "WRITE_SCOPE_INVALID")).toBe(true);
  });

  it("尚未创建的安全子目录被允许", async () => {
    const result = await preflightAutoEdit(
      { ...baseRequest(authorized), write_roots: [resolve(workspace, "out", "deep", "nested")] },
      { repoRoot: REPO_ROOT, report },
    );
    expect(result.checks.find((item) => item.id === "write_scope")?.status).toBe("pass");
    expect(result.decision).toBe("proceed");
  });
});

describe("指纹的关键字段与顺序无关", () => {
  function fingerprintBase(): Parameters<typeof requestFingerprint>[0] {
    return {
      source_dir: authorized.root,
      goal: "把这批旅行素材剪成 90 秒横片",
      task_type: "travel_food" as const,
      write_roots: [resolve(workspace, "out")],
      index_sha256: authorized.index_sha256,
    };
  }

  it("授权证据、范围与非真实素材许可不同则指纹不同", () => {
    const base = fingerprintBase();
    const grants = authorized.grants;
    const full = requestFingerprint({ ...base, authorizations: grants });
    const otherEvidencePath = grants.map((grant, index) => (index === 0 ? { ...grant, evidence_path: grant.evidence_path + ".copy" } : grant));
    const otherEvidenceSha = grants.map((grant, index) => (index === 0 ? { ...grant, evidence_sha256: "b".repeat(64) } : grant));
    const otherScope = grants.map((grant, index) => (index === 0 ? { ...grant, scope: "export-only" as unknown as "edit-selection" } : grant));
    const otherAllows = grants.map((grant, index) => (index === 0 ? { ...grant, allows_non_real_material: !grant.allows_non_real_material } : grant));
    const otherGrantor = grants.map((grant, index) => (index === 0 ? { ...grant, granted_by: grant.granted_by + "-2" } : grant));
    for (const variant of [otherEvidencePath, otherEvidenceSha, otherScope, otherAllows, otherGrantor]) {
      expect(requestFingerprint({ ...base, authorizations: variant })).not.toBe(full);
    }
  });

  it("授权顺序与写入根顺序不影响指纹", () => {
    const base = fingerprintBase();
    const grants = authorized.grants;
    const forward = requestFingerprint({
      ...base,
      write_roots: [resolve(workspace, "out-a"), resolve(workspace, "out-b")],
      authorizations: grants,
    });
    const reversed = requestFingerprint({
      ...base,
      write_roots: [resolve(workspace, "out-b"), resolve(workspace, "out-a")],
      authorizations: [...grants].reverse(),
    });
    expect(forward).toBe(reversed);
  });

  it("预检指纹随授权记录变化，旧指纹不会误命中既有作业", async () => {
    const first = await preflightAutoEdit(baseRequest(authorized), { repoRoot: REPO_ROOT, report });
    const changed = await preflightAutoEdit(
      { ...baseRequest(authorized), authorizations: authorized.grants.map((grant, index) => (index === 0 ? { ...grant, evidence_sha256: "c".repeat(64) } : grant)) },
      { repoRoot: REPO_ROOT, report },
    );
    expect(changed.request_fingerprint).not.toBe(first.request_fingerprint);
  });
});

describe("正式写入提示", () => {
  it("列出三项独立必要条件，单一确认不解锁", async () => {
    const result = await preflightAutoEdit(
      { ...baseRequest(authorized), formal_write_requested: true },
      { repoRoot: REPO_ROOT, report },
    );
    const blocked = result.gaps.find((item) => item.code === "FORMAL_WRITE_BLOCKED");
    expect(blocked?.recovery).toContain("独立必要条件");
    expect(blocked?.recovery).toContain("单一确认不解锁");
    expect(blocked?.recovery).toContain("trusted_ui");
    expect(blocked?.recovery).toContain("PreparedDraftVerifier");
    const execute = result.next_actions.find((item) => item.step === "执行");
    expect(execute?.blocked).toBe(true);
    expect(execute?.blocked_reason).toContain("独立必要条件");
    expect(execute?.blocked_reason).toContain("单一确认不解锁");
  });
});
