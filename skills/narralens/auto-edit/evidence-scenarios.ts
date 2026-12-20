/**
 * NL-020 · 取证场景（只读演示）。
 *
 * 为「能力发现 + 预检」生成可复现的正例与负例，并把结果写成证据 JSON。
 * 场景素材全部是标注 TEST_FIXTURE 的合成小文件，不是真实原料，也不代表任何真实素材已验证。
 *
 * 写入范围：只写调用方给定的输出目录（默认 var/main-transfer/NL-020/evidence）。
 */

import { createHash } from "node:crypto";
import { mkdir, realpath, writeFile } from "node:fs/promises";
import { basename, resolve } from "node:path";

import {
  SEGMENT_INDEX_SCHEMA,
  type SegmentIndex,
  type SourceRecord,
} from "../../../src/host/assets/segment-index.js";
import type { SourceAuthorization } from "../../../src/host/creative/edit-proposal.js";
import {
  discoverCapabilities,
  type BinaryProbe,
  type CapabilityReport,
} from "./capability-discovery.js";
import {
  checkResumeConsistency,
  directoryDigest,
  parseAutoEditRequest,
  preflightAutoEdit,
  toWindowsPath,
  type AutoEditRequest,
  type PreflightResult,
} from "./preflight.js";

export interface FixtureFile {
  readonly relative_path: string;
  readonly content: string;
  readonly rights: "UNKNOWN" | "recorded";
  readonly origin_label: string;
  readonly status?: "indexed" | "isolated";
}

export interface FixtureResult {
  readonly root: string;
  readonly index_path: string;
  readonly index_sha256: string;
  readonly sources: readonly SourceRecord[];
  readonly grants: readonly SourceAuthorization[];
}

function sha256(text: string): string {
  return createHash("sha256").update(text).digest("hex");
}

function buildSource(root: string, file: FixtureFile, digest: string, bytes: number): SourceRecord {
  const sourceId = "src_" + sha256(root + "/" + file.relative_path).slice(0, 12);
  return {
    source_id: sourceId,
    sha256: digest,
    status: file.status ?? "indexed",
    root,
    relative_path: file.relative_path,
    bytes,
    origin: {
      label: file.origin_label,
      evidence_path: null,
      evidence_sha256: null,
      note: "NL-020 取证合成件，不是真实素材。",
    },
    duplicates: [],
    verified_unchanged: true,
    probe: null,
    error: null,
    audio: null,
    transcript: null,
    rights: file.rights === "recorded"
      ? {
        state: "recorded",
        source_label: "NL020_FIXTURE_RIGHTS",
        license_label: "FIXTURE_ONLY",
        evidence_path: root + "/" + file.relative_path + ".rights.json",
        evidence_sha256: sha256("rights:" + file.relative_path),
      }
      : { state: "UNKNOWN", source_label: null, license_label: null, evidence_path: null, evidence_sha256: null },
    segments: [],
    gaps: [],
  };
}

/** 写出一个合成原料目录与对应索引；目录内文件全部为文本字节，不是可播放媒体。 */
export async function writeFixture(root: string, files: readonly FixtureFile[]): Promise<FixtureResult> {
  await mkdir(root, { recursive: true });
  const realRoot = await realpath(root);
  const sources: SourceRecord[] = [];
  for (const file of files) {
    const absolute = resolve(realRoot, file.relative_path);
    await mkdir(resolve(absolute, ".."), { recursive: true });
    await writeFile(absolute, file.content, "utf8");
    sources.push(buildSource(realRoot, file, sha256(file.content), Buffer.byteLength(file.content, "utf8")));
  }
  const index: SegmentIndex = {
    schema: SEGMENT_INDEX_SCHEMA,
    runner_version: "nl020-evidence-fixture",
    upstream: { pinned_sha: "FIXTURE", observed_sha: "FIXTURE", tool_file_digests: {} },
    lock: { kind: "none", detail: "NL-020 取证夹具，未使用 Host 租约。" },
    roots: [realRoot],
    sources,
    skipped: [],
    gaps: [],
  };
  // 索引放在原料目录之外，按目录名区分，避免多个夹具互相覆盖。
  const indexPath = resolve(realRoot, "..", basename(realRoot) + ".index.json");
  const indexText = JSON.stringify(index, null, 2);
  await writeFile(indexPath, indexText, "utf8");
  const grants: SourceAuthorization[] = sources.map((source) => ({
    source_id: source.source_id,
    sha256: source.sha256,
    scope: "edit-selection",
    granted_by: "NL020_EVIDENCE_FIXTURE_GRANT",
    evidence_path: resolve(realRoot, "..", basename(realRoot) + ".grant-" + source.source_id + ".txt"),
    evidence_sha256: sha256("grant:" + source.source_id),
    note: "仅用于 NL-020 取证；允许非真实素材。",
    allows_non_real_material: true,
  }));
  return {
    root: realRoot,
    index_path: indexPath,
    index_sha256: sha256(indexText),
    sources,
    grants,
  };
}

export interface ScenarioOutcome {
  readonly name: string;
  readonly expectation: string;
  readonly actual: string;
  readonly ok: boolean;
  readonly detail: string;
}

export interface EvidenceBundle {
  readonly capability_report: CapabilityReport;
  readonly degraded_report: CapabilityReport;
  readonly scenarios: readonly ScenarioOutcome[];
  readonly results: Readonly<Record<string, PreflightResult>>;
  readonly resume_verdict: ReturnType<typeof checkResumeConsistency>;
  readonly input_digests_before: string;
  readonly input_digests_after: string;
  readonly windows_paths: Readonly<Record<string, string | null>>;
}

const UNAVAILABLE_PROBE: BinaryProbe = async () => ({ ok: false, version: null, detail: "取证模拟：工具缺失" });

/**
 * 运行全部取证场景。只读仓库；只写 fixtureRoot 与 outDir。
 */
export async function runEvidenceScenarios(
  repoRoot: string,
  fixtureRoot: string,
): Promise<EvidenceBundle> {
  const report = await discoverCapabilities({ repoRoot });
  const degradedReport = await discoverCapabilities({ repoRoot, probeBinary: UNAVAILABLE_PROBE, readUpstream: false });

  const fixture = await writeFixture(resolve(fixtureRoot, "authorized"), [
    { relative_path: "a.mp4", content: "NL020-FIXTURE-A", rights: "UNKNOWN", origin_label: "TEST_FIXTURE" },
    { relative_path: "nested/b.wav", content: "NL020-FIXTURE-B", rights: "recorded", origin_label: "TEST_FIXTURE" },
  ]);
  const unauthFixture = await writeFixture(resolve(fixtureRoot, "unauthorized"), [
    { relative_path: "c.mp4", content: "NL020-FIXTURE-C", rights: "UNKNOWN", origin_label: "TEST_FIXTURE" },
  ]);

  const digestBefore = await directoryDigest(fixture.root);

  const base: AutoEditRequest = {
    source_dir: fixture.root,
    goal: "把这批旅行素材剪成 90 秒横片，保留现场声",
    allowed_roots: [fixtureRoot],
    write_roots: [resolve(fixtureRoot, "out")],
    index_path: fixture.index_path,
    authorizations: fixture.grants,
  };

  const results: Record<string, PreflightResult> = {};
  const scenarios: ScenarioOutcome[] = [];
  const record = (name: string, expectation: string, actual: string, ok: boolean, detail: string): void => {
    scenarios.push({ name, expectation, actual, ok, detail });
  };

  results["positive_authorized"] = await preflightAutoEdit(base, { repoRoot, report });
  record(
    "positive_authorized",
    "proceed",
    results["positive_authorized"].decision,
    results["positive_authorized"].decision === "proceed",
    "两个合成件均有绑定摘要的授权；任务类型由目标推断。",
  );

  const unknownCapability = await preflightAutoEdit(
    { ...base, required_capabilities: ["mcp_tool:narralens_does_not_exist"] },
    { repoRoot, report },
  );
  results["negative_unknown_capability"] = unknownCapability;
  record(
    "negative_unknown_capability",
    "refuse + CAPABILITY_UNKNOWN",
    unknownCapability.decision + " + " + unknownCapability.gaps.map((item) => item.code).join(","),
    unknownCapability.decision === "refuse" && unknownCapability.gaps.some((item) => item.code === "CAPABILITY_UNKNOWN"),
    "未知能力不得静默替代。",
  );

  const trustedRoute = await preflightAutoEdit(
    { ...base, required_capabilities: ["trusted_route:intake.confirm"] },
    { repoRoot, report },
  );
  results["negative_trusted_route"] = trustedRoute;
  record(
    "negative_trusted_route",
    "refuse + CAPABILITY_NOT_CALLABLE",
    trustedRoute.decision + " + " + trustedRoute.gaps.map((item) => item.code).join(","),
    trustedRoute.decision === "refuse" && trustedRoute.gaps.some((item) => item.code === "CAPABILITY_NOT_CALLABLE"),
    "trusted_ui 路由不可由 Agent 调用，不得代答。",
  );

  const rightsUnknown = await preflightAutoEdit(
    {
      source_dir: unauthFixture.root,
      goal: "把这批旅行素材剪成 90 秒横片",
      allowed_roots: [fixtureRoot],
      write_roots: [resolve(fixtureRoot, "out")],
      index_path: unauthFixture.index_path,
    },
    { repoRoot, report },
  );
  results["negative_rights_unknown"] = rightsUnknown;
  record(
    "negative_rights_unknown",
    "refuse + RIGHTS_UNKNOWN_NOT_AUTHORIZED",
    rightsUnknown.decision + " + " + rightsUnknown.gaps.map((item) => item.code).join(","),
    rightsUnknown.decision === "refuse" && rightsUnknown.gaps.some((item) => item.code === "RIGHTS_UNKNOWN_NOT_AUTHORIZED"),
    "权利 UNKNOWN 且无授权，fail closed。",
  );

  const outOfScope = await preflightAutoEdit(
    { ...base, allowed_roots: [resolve(fixtureRoot, "elsewhere")] },
    { repoRoot, report },
  );
  results["negative_out_of_scope"] = outOfScope;
  record(
    "negative_out_of_scope",
    "refuse + SOURCE_DIR_OUT_OF_SCOPE",
    outOfScope.decision + " + " + outOfScope.gaps.map((item) => item.code).join(","),
    outOfScope.decision === "refuse" && outOfScope.gaps.some((item) => item.code === "SOURCE_DIR_OUT_OF_SCOPE"),
    "越界路径不得读取。",
  );

  const writeForbidden = await preflightAutoEdit(
    { ...base, write_roots: [resolve(repoRoot, "src", "host")] },
    { repoRoot, report },
  );
  results["negative_write_scope"] = writeForbidden;
  record(
    "negative_write_scope",
    "refuse + WRITE_SCOPE_INVALID",
    writeForbidden.decision + " + " + writeForbidden.gaps.map((item) => item.code).join(","),
    writeForbidden.decision === "refuse" && writeForbidden.gaps.some((item) => item.code === "WRITE_SCOPE_INVALID"),
    "写入范围不得落在受保护路径或原料目录内。",
  );

  const formalWrite = await preflightAutoEdit(
    { ...base, create_job_requested: true },
    { repoRoot, report },
  );
  results["negative_formal_write"] = formalWrite;
  record(
    "negative_formal_write",
    "refuse + FORMAL_WRITE_BLOCKED",
    formalWrite.decision + " + " + formalWrite.gaps.map((item) => item.code).join(","),
    formalWrite.decision === "refuse" && formalWrite.gaps.some((item) => item.code === "FORMAL_WRITE_BLOCKED"),
    "本包不创建正式作业、不写正式工程（B-NL018）。",
  );

  const partial = await preflightAutoEdit(
    { ...base, authorizations: fixture.grants.slice(0, 1) },
    { repoRoot, report },
  );
  results["degraded_partial_authorization"] = partial;
  record(
    "degraded_partial_authorization",
    "degraded + SOURCES_ISOLATED",
    partial.decision + " + " + partial.gaps.map((item) => item.code).join(","),
    partial.decision === "degraded" && partial.gaps.some((item) => item.code === "SOURCES_ISOLATED"),
    "缺授权的素材只隔离，不静默进入候选。",
  );

  const degradedTools = await preflightAutoEdit(base, { repoRoot, report: degradedReport });
  results["degraded_missing_tools"] = degradedTools;
  record(
    "degraded_missing_tools",
    "degraded + TOOL_UNAVAILABLE",
    degradedTools.decision + " + " + degradedTools.gaps.map((item) => item.code).join(","),
    degradedTools.decision === "degraded" && degradedTools.gaps.some((item) => item.code === "TOOL_UNAVAILABLE"),
    "缺工具只降级为离线候选，不外发、不下载、不付费。",
  );

  const first = results["positive_authorized"];
  const duplicate = await preflightAutoEdit(
    {
      ...base,
      prior_requests: [
        {
          fingerprint: first.request_fingerprint,
          project_id: "prj_nl020_demo",
          revision: "rev_1",
          run_id: "run_nl020_demo",
          job_id: "job_nl020_demo",
          last_successful_step: "预检",
        },
      ],
    },
    { repoRoot, report },
  );
  results["duplicate_request"] = duplicate;
  record(
    "duplicate_request",
    "resume 且不创建作业",
    duplicate.decision + " / creates_job=" + String(duplicate.creates_job),
    duplicate.decision === "resume" && duplicate.creates_job === false && duplicate.resume_of !== null,
    "同指纹请求只恢复既有作业，不重复创建。",
  );

  const invalid = parseAutoEditRequest({ ...base, unexpected_field: true });
  record(
    "negative_invalid_request",
    "拒绝未知字段",
    invalid.ok ? "accepted" : "rejected: " + invalid.errors.join("；"),
    !invalid.ok,
    "未知字段一律拒绝，与 Host 规则一致。",
  );

  const resumeVerdict = checkResumeConsistency(
    {
      project_id: "prj_nl020_demo",
      revision: "rev_1",
      run_id: "run_nl020_demo",
      job_id: "job_nl020_demo",
      source_digests: { [fixture.sources[0]?.source_id ?? "src"]: fixture.sources[0]?.sha256 ?? "" },
    },
    {
      project_id: "prj_nl020_demo",
      revision: "rev_2",
      run_id: "run_nl020_demo",
      job_id: "job_nl020_demo",
      source_digests: { [fixture.sources[0]?.source_id ?? "src"]: fixture.sources[0]?.sha256 ?? "" },
    },
  );
  record(
    "negative_resume_mismatch",
    "不一致不得恢复",
    resumeVerdict.consistent ? "consistent" : "mismatch: " + resumeVerdict.mismatches.join("；"),
    !resumeVerdict.consistent && resumeVerdict.gap !== null,
    "读回的修订与交接记录不一致时禁止 resume。",
  );

  const digestAfter = await directoryDigest(fixture.root);
  record(
    "no_side_effects",
    "原料目录摘要前后一致",
    digestBefore === digestAfter ? "identical" : "changed",
    digestBefore === digestAfter,
    "预检只读：原料目录内容摘要 " + digestBefore + "。",
  );

  return {
    capability_report: report,
    degraded_report: degradedReport,
    scenarios,
    results,
    resume_verdict: resumeVerdict,
    input_digests_before: digestBefore,
    input_digests_after: digestAfter,
    windows_paths: {
      fixture_root: toWindowsPath(fixture.root),
      index: toWindowsPath(fixture.index_path),
      repo_root: toWindowsPath(resolve(repoRoot)),
    },
  };
}
