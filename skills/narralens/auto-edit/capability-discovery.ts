/**
 * NL-020 · 只读能力发现（C01 / C09 / C12）。
 *
 * 目标：把「已发现的 Host 能力」变成可核对的事实清单，而不是一句「应该可以」。
 *
 * 硬约束：
 *   - 只读：不写工程、不创建作业、不写 vendor、不写上游 checkpoint；
 *   - 不触网、不下载、不外发、不付费：本模块不发起任何网络请求，也不连接 Host，
 *     Host 存活一律标为 not_probed，由使用者按 SKILL.md 的入口自行连接；
 *   - 复用既有入口：MCP 能力来自冻结注册表视图（src/mcp/registry-view.ts 的只读再导出），
 *     上游管线来自 NL-015 已验收的 PipelineBridge，本模块不复制、不改写其语义；
 *   - 未知即缺口：任何读不到、认不出、被分类为未批准的能力都返回可恢复缺口，
 *     不做静默替代。
 */

import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { readFile, stat } from "node:fs/promises";
import { resolve } from "node:path";

import {
  AGENT_RESOURCES,
  AGENT_ROUTE_COUNT,
  AGENT_ROUTES,
  callableTools,
  exposedToolNames,
  unexposedRoutes,
} from "../../narralens-lib/lib/agent-registry.js";
import { PipelineBridge } from "../../../src/adapters/openmontage/pipeline-bridge.js";
import {
  TASK_TYPES,
  TASK_TYPE_PIPELINES,
  TOOL_DECISIONS,
  decideTool,
} from "../../../src/adapters/openmontage/pipeline-stage-policy.js";
import {
  PINNED_UPSTREAM_SHA,
  type UpstreamCommandRunner,
} from "../../../src/adapters/openmontage/upstream-readonly-reader.js";

export const AUTO_EDIT_CAPABILITY_SCHEMA = "narralens.auto_edit.capability_report@1";

/** 可恢复缺口：与 NL-015 CapabilityGap 同构，便于同一套回执与交接阅读。 */
export interface AutoEditGap {
  readonly code: string;
  readonly detail: string;
  readonly recoverable: boolean;
  readonly recovery: string;
}

export type CapabilityKind =
  | "mcp_tool"
  | "mcp_resource"
  | "trusted_route"
  | "upstream_pipeline"
  | "upstream_tool"
  | "local_binary";

export type CapabilityAvailability = "available" | "unavailable" | "unknown";

export interface DiscoveredCapability {
  readonly id: string;
  readonly kind: CapabilityKind;
  readonly availability: CapabilityAvailability;
  /** 入口：文件路径或固定命令形状。 */
  readonly entry: string;
  readonly version: string | null;
  /** 可用性证据：摘要、命令读数或缺失原因。 */
  readonly evidence: string;
  readonly detail: string;
  /** 是否可由 Agent 调用；trusted_ui 与 native_bridge 路由恒为 false。 */
  readonly callable: boolean;
}

export interface CapabilityReport {
  readonly schema: typeof AUTO_EDIT_CAPABILITY_SCHEMA;
  readonly repo_root: string;
  readonly read_only: true;
  readonly network_access: false;
  readonly paid_calls: false;
  readonly mcp: {
    readonly entry: string;
    readonly entry_sha256: string | null;
    readonly wrapper: string;
    readonly wrapper_sha256: string | null;
    readonly registry_path: string;
    readonly registry_sha256: string | null;
    readonly registry_version: string | null;
    readonly registry_state: string | null;
    readonly route_count: number;
    readonly tool_count: number;
    readonly unexposed_route_count: number;
    readonly resource_count: number;
  };
  readonly host: {
    readonly configured_url: string | null;
    readonly loopback: boolean;
    readonly reachability: "not_probed";
    readonly note: string;
  };
  readonly upstream: {
    readonly attempted: boolean;
    readonly pinned_sha: string;
    readonly observed_sha: string | null;
    readonly tree_dirty: boolean | null;
    readonly pipeline_count: number;
    readonly ok: boolean;
  };
  readonly task_types: readonly string[];
  readonly capabilities: readonly DiscoveredCapability[];
  readonly gaps: readonly AutoEditGap[];
  /** 本包一律禁止的路线，写进报告以免接手终端误以为可做。 */
  readonly forbidden: readonly string[];
}

export interface BinaryProbeResult {
  readonly ok: boolean;
  readonly version: string | null;
  readonly detail: string;
}

export type BinaryProbe = (command: string, args: readonly string[]) => Promise<BinaryProbeResult>;

export interface DiscoveryOptions {
  readonly repoRoot: string;
  /** 是否只读读取上游六条管线（NL-015 PipelineBridge）。默认 true。 */
  readonly readUpstream?: boolean;
  readonly pythonExecutable?: string;
  readonly probeBinary?: BinaryProbe;
  readonly runCommand?: UpstreamCommandRunner;
  readonly hostUrl?: string | null;
}

/** 固定命令形状：只允许这五条，只读版本读数，禁止 shell 与任意参数。 */
export const LOCAL_BINARY_PROBES = [
  { id: "local_binary:node", command: "node", args: ["--version"], required_for: "运行 MCP 入口与本脚本" },
  { id: "local_binary:python3", command: "python3", args: ["--version"], required_for: "只读读取上游管线定义" },
  { id: "local_binary:ffprobe", command: "ffprobe", args: ["-version"], required_for: "素材探测与对帧核对" },
  { id: "local_binary:ffmpeg", command: "ffmpeg", args: ["-version"], required_for: "本地分析与候选衍生段" },
  { id: "local_binary:git", command: "git", args: ["--version"], required_for: "观测上游固定 SHA 与工作树" },
] as const;

const DEFAULT_PROBE_TIMEOUT_MS = 10_000;
const FORBIDDEN_ROUTES = [
  "publish（发布）",
  "compose（上游合成出片）",
  "网络访问与下载",
  "付费或生成式调用",
  "上游 checkpoint 写入",
  "覆盖原片",
  "代答 trusted_ui 或权限菜单",
] as const;

/** 只读版本探测：固定 argv、shell:false、无网络、无写盘。 */
export function createDefaultBinaryProbe(timeoutMs: number = DEFAULT_PROBE_TIMEOUT_MS): BinaryProbe {
  return async (command: string, args: readonly string[]): Promise<BinaryProbeResult> =>
    await new Promise<BinaryProbeResult>((resolvePromise) => {
      let settled = false;
      let timer: ReturnType<typeof setTimeout> | null = null;
      const finish = (value: BinaryProbeResult): void => {
        if (settled) return;
        settled = true;
        if (timer !== null) clearTimeout(timer);
        resolvePromise(value);
      };
      const child = spawn(command, [...args], {
        shell: false,
        windowsHide: true,
        stdio: ["ignore", "pipe", "pipe"],
        env: { PATH: process.env["PATH"] ?? "", LANG: "C.UTF-8" },
      });
      let out = "";
      child.stdout.on("data", (chunk: Buffer) => {
        if (out.length < 4096) out += chunk.toString("utf8");
      });
      child.on("error", (error: Error) => {
        finish({ ok: false, version: null, detail: "无法启动：" + error.message });
      });
      child.on("close", (code: number | null) => {
        if (code !== 0) {
          finish({ ok: false, version: null, detail: "退出码 " + String(code) });
          return;
        }
        const first = (out.split("\n")[0] ?? "").trim();
        finish({ ok: true, version: first.length > 0 ? first : null, detail: first });
      });
      timer = setTimeout(() => {
        child.kill("SIGTERM");
        finish({ ok: false, version: null, detail: "探测超时" });
      }, timeoutMs);
    });
}

async function sha256OfFile(path: string): Promise<string | null> {
  try {
    return createHash("sha256").update(await readFile(path)).digest("hex");
  } catch {
    return null;
  }
}

async function fileExists(path: string): Promise<boolean> {
  try {
    return (await stat(path)).isFile();
  } catch {
    return false;
  }
}

function gap(code: string, detail: string, recovery: string, recoverable = true): AutoEditGap {
  return { code, detail, recoverable, recovery };
}

/** Host 地址只做配置校验：必须是回环地址。本模块从不连接它。 */
export function isLoopbackUrl(value: string): boolean {
  try {
    const url = new URL(value);
    const host = url.hostname.toLowerCase();
    return host === "127.0.0.1" || host === "localhost" || host === "::1" || host === "[::1]";
  } catch {
    return false;
  }
}

/**
 * 只读能力发现。不产生任何副作用：不写盘、不触网、不创建作业。
 */
export async function discoverCapabilities(options: DiscoveryOptions): Promise<CapabilityReport> {
  const repoRoot = resolve(options.repoRoot);
  const probe = options.probeBinary ?? createDefaultBinaryProbe();
  const capabilities: DiscoveredCapability[] = [];
  const gaps: AutoEditGap[] = [];

  const entryPath = resolve(repoRoot, "src", "mcp", "stdio-main.ts");
  const wrapperPath = resolve(repoRoot, "skills", "narralens", "bin", "narralens-mcp.mjs");
  const registryPath = resolve(repoRoot, "contracts", "agent-driven-a.registry.json");
  const entrySha = await sha256OfFile(entryPath);
  const wrapperSha = await sha256OfFile(wrapperPath);
  const registrySha = await sha256OfFile(registryPath);

  let registryVersion: string | null = null;
  let registryState: string | null = null;
  try {
    const raw = JSON.parse(await readFile(registryPath, "utf8")) as Record<string, unknown>;
    registryVersion = typeof raw["version"] === "string" ? (raw["version"] as string) : null;
    registryState = typeof raw["state"] === "string" ? (raw["state"] as string) : null;
  } catch (error) {
    gaps.push(gap(
      "MCP_REGISTRY_UNREADABLE",
      "无法读取冻结注册表：" + (error instanceof Error ? error.message : String(error)),
      "确认仓库完整后重跑；在此之前不得声称任何 MCP 能力。",
    ));
  }
  if (entrySha === null) {
    gaps.push(gap(
      "MCP_ENTRY_MISSING",
      "MCP 入口 src/mcp/stdio-main.ts 不可读。",
      "恢复仓库后重跑；不得改用其他入口或自建 MCP 服务。",
    ));
  }

  const toolNames = exposedToolNames();
  for (const tool of callableTools()) {
    capabilities.push({
      id: "mcp_tool:" + tool.name,
      kind: "mcp_tool",
      availability: entrySha === null ? "unknown" : "available",
      entry: "src/mcp/stdio-main.ts",
      version: registryVersion,
      evidence: "注册表 " + (registrySha ?? "UNKNOWN") + " 路由 " + tool.route + "；入口摘要 " + (entrySha ?? "UNKNOWN"),
      detail: "输出 " + tool.output + "，scope " + tool.scope + "。Host 存活未探测。",
      callable: true,
    });
  }
  for (const route of unexposedRoutes()) {
    capabilities.push({
      id: "trusted_route:" + route.id,
      kind: "trusted_route",
      availability: "unavailable",
      entry: "trusted_ui / native_bridge",
      version: registryVersion,
      evidence: "冻结注册表未给该路由 MCP 工具（" + route.reason + "）",
      detail: "必须由人在工作台或原生编辑器确认；Agent 不得代答。",
      callable: false,
    });
  }
  for (const resource of AGENT_RESOURCES) {
    capabilities.push({
      id: "mcp_resource:" + resource.uri,
      kind: "mcp_resource",
      availability: entrySha === null ? "unknown" : "available",
      entry: "src/mcp/stdio-main.ts",
      version: registryVersion,
      evidence: "注册表资源，投影自路由 " + resource.source,
      detail: resource.projection ?? "只读资源。",
      callable: true,
    });
  }

  const hostUrl = options.hostUrl === undefined ? (process.env["NARRALENS_HOST_URL"] ?? null) : options.hostUrl;
  const loopback = hostUrl === null ? false : isLoopbackUrl(hostUrl);
  if (hostUrl !== null && !loopback) {
    gaps.push(gap(
      "HOST_URL_NOT_LOOPBACK",
      "NARRALENS_HOST_URL 不是回环地址：" + hostUrl,
      "改为 127.0.0.1 / localhost 后重跑；本模块不连接任何非回环地址。",
    ));
  }
  gaps.push(gap(
    "HOST_LIVENESS_NOT_PROBED",
    "本模块不连接 Host，Host 是否存活未探测。",
    "按 SKILL.md 的 stdio 入口连接后，用 narralens_health_read 读回；未读到前不得声称可执行。",
  ));

  for (const item of LOCAL_BINARY_PROBES) {
    const result = await probe(item.command, item.args);
    capabilities.push({
      id: item.id,
      kind: "local_binary",
      availability: result.ok ? "available" : "unavailable",
      entry: item.command + " " + item.args.join(" "),
      version: result.version,
      evidence: result.detail,
      detail: "用途：" + item.required_for + "。",
      callable: result.ok,
    });
    if (!result.ok) {
      gaps.push(gap(
        "LOCAL_BINARY_UNAVAILABLE",
        item.command + " 不可用（" + result.detail + "），影响：" + item.required_for + "。",
        "安装或修复该工具后重跑；缺工具时只能降级为离线候选建议，不得替代或外发。",
      ));
    }
  }

  const vendorDir = resolve(repoRoot, "vendor", "OpenMontage");
  for (const name of Object.keys(TOOL_DECISIONS)) {
    const decision = decideTool(name);
    const scriptPath = resolve(vendorDir, "tools", "analysis", name + ".py");
    const present = await fileExists(scriptPath);
    const sha = present ? await sha256OfFile(scriptPath) : null;
    capabilities.push({
      id: "upstream_tool:" + name,
      kind: "upstream_tool",
      availability: decision.approved && present ? "available" : "unavailable",
      entry: "vendor/OpenMontage/tools/analysis/" + name + ".py",
      version: PINNED_UPSTREAM_SHA,
      evidence: present ? "脚本摘要 " + (sha ?? "UNKNOWN") : "未在 tools/analysis 下找到脚本",
      detail: decision.classification + "：" + decision.reason,
      callable: decision.approved && present,
    });
  }

  let observedSha: string | null = null;
  let treeDirty: boolean | null = null;
  let pipelineCount = 0;
  let upstreamOk = false;
  const readUpstream = options.readUpstream ?? true;
  if (readUpstream) {
    const bridge = new PipelineBridge({
      repoRoot,
      ...(options.pythonExecutable === undefined ? {} : { pythonExecutable: options.pythonExecutable }),
      ...(options.runCommand === undefined ? {} : { runCommand: options.runCommand }),
    });
    const described = await bridge.describeAllPipelines();
    // 映射与缺口以 NL-015 的 describeAllPipelines 为准；再只读读一次上游，
    // 取 describeAllPipelines 不返回的工作树与摘要事实。两次都是只读，不写 vendor。
    const outcome = await bridge.read();
    if (outcome.ok) {
      treeDirty = outcome.read.tree_dirty;
      if (observedSha === null) observedSha = outcome.read.head_sha;
    }
    observedSha = described.observed_sha;
    upstreamOk = described.ok;
    pipelineCount = described.mappings.length;
    for (const mapping of described.mappings) {
      capabilities.push({
        id: "upstream_pipeline:" + mapping.pipeline,
        kind: "upstream_pipeline",
        availability: mapping.halted ? "unavailable" : "available",
        entry: "vendor/OpenMontage/pipeline_defs/" + mapping.pipeline + ".yaml",
        version: mapping.version,
        evidence: "固定 " + PINNED_UPSTREAM_SHA + "，观测 " + (observedSha ?? "UNKNOWN"),
        detail: mapping.halted
          ? "该路径停用：" + (mapping.halt_reason ?? "未知原因")
          : "stage 顺序 " + mapping.stage_order.join(" → "),
        callable: !mapping.halted,
      });
    }
    for (const item of described.gaps) {
      gaps.push({
        code: item.code,
        detail: item.detail,
        recoverable: item.recoverable,
        recovery: item.recovery,
      });
    }
  } else {
    gaps.push(gap(
      "UPSTREAM_NOT_READ",
      "本次未读取上游管线（readUpstream=false）。",
      "需要上游能力时以 readUpstream=true 重跑；不得凭记忆声称管线可用。",
    ));
  }

  const taskTypePipelines: string[] = [];
  for (const taskType of TASK_TYPES) {
    taskTypePipelines.push(taskType + " → " + TASK_TYPE_PIPELINES[taskType].join(", "));
  }

  return {
    schema: AUTO_EDIT_CAPABILITY_SCHEMA,
    repo_root: repoRoot,
    read_only: true,
    network_access: false,
    paid_calls: false,
    mcp: {
      entry: "src/mcp/stdio-main.ts",
      entry_sha256: entrySha,
      wrapper: "skills/narralens/bin/narralens-mcp.mjs",
      wrapper_sha256: wrapperSha,
      registry_path: "contracts/agent-driven-a.registry.json",
      registry_sha256: registrySha,
      registry_version: registryVersion,
      registry_state: registryState,
      route_count: AGENT_ROUTE_COUNT,
      tool_count: toolNames.length,
      unexposed_route_count: AGENT_ROUTES.length - toolNames.length,
      resource_count: AGENT_RESOURCES.length,
    },
    host: {
      configured_url: hostUrl,
      loopback,
      reachability: "not_probed",
      note: "本模块不连接 Host；连接与健康读数由 SKILL.md 的 stdio 入口负责。",
    },
    upstream: {
      attempted: readUpstream,
      pinned_sha: PINNED_UPSTREAM_SHA,
      observed_sha: observedSha,
      tree_dirty: treeDirty,
      pipeline_count: pipelineCount,
      ok: upstreamOk,
    },
    task_types: taskTypePipelines,
    capabilities,
    gaps,
    forbidden: [...FORBIDDEN_ROUTES],
  };
}

/** 能力清单里按 id 查找；未知 id 返回 null，由调用方 fail closed。 */
export function findCapability(report: CapabilityReport, id: string): DiscoveredCapability | null {
  return report.capabilities.find((item) => item.id === id) ?? null;
}

/** 可调用的能力 id 列表，供预检与交接包引用。 */
export function callableCapabilityIds(report: CapabilityReport): readonly string[] {
  return report.capabilities.filter((item) => item.callable && item.availability === "available").map((item) => item.id);
}
