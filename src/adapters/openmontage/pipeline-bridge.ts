/**
 * C03 · PipelineBridge。
 *
 * 上游（vendor/OpenMontage，固定 9327439d）→ 每个 stage 的复用/替代/跳过、依赖与能力缺口 → C04。
 *
 * 硬约束：
 *   - 只读上游，不写 vendor、不写上游 checkpoint、不触网、不下载、不外发、不付费；
 *   - 版本漂移或上游工作树被污染时拒绝沿用旧结果，只返回可恢复缺口；
 *   - publish 阶段一律禁用；未知步骤停该路径，不猜测。
 */

import { resolve } from "node:path";
import {
  PINNED_UPSTREAM_SHA,
  SUPPORTED_PIPELINES,
  UpstreamReadError,
  readUpstreamPipelines,
  type SupportedPipeline,
  type UpstreamCommandRunner,
  type UpstreamPipelineManifest,
  type UpstreamReadResult,
  type UpstreamReaderOptions,
  type UpstreamStage,
  type UpstreamSubStage,
} from "./upstream-readonly-reader.js";
import {
  DISPOSITION_LABELS,
  KNOWN_STAGE_POLICIES,
  KNOWN_SUB_STAGE_POLICIES,
  PIPELINE_STAGE_NOTES,
  PUBLISH_STEP_PREFIX,
  TASK_TYPE_LABELS,
  TASK_TYPE_NOTES,
  TASK_TYPE_PIPELINES,
  decideTool,
  describeGuardrails,
  type BridgeGuardrails,
  type StageDisposition,
  type StagePolicyEntry,
  type TaskType,
  type ToolClassification,
} from "./pipeline-stage-policy.js";

export const TASK_ROUTE_SCHEMA = "narralens.openmontage.task_route@1";

export interface CapabilityGap {
  readonly code: string;
  readonly detail: string;
  readonly recoverable: boolean;
  readonly recovery: string;
  readonly pipeline: string | null;
  readonly stage: string | null;
  readonly tool: string | null;
}

export interface BlockedTool {
  readonly tool: string;
  readonly classification: ToolClassification;
  readonly reason: string;
}

export interface StageMapping {
  readonly pipeline: string;
  readonly step: string;
  readonly order: number;
  readonly upstream_skill: string | null;
  readonly upstream_tools: readonly string[];
  readonly approved_tools: readonly string[];
  readonly blocked_tools: readonly BlockedTool[];
  readonly disposition: StageDisposition;
  readonly disposition_label: string;
  readonly reason: string;
  readonly local_replacement: string | null;
  readonly dependencies: {
    readonly upstream_artifacts_in: readonly string[];
    readonly local: readonly string[];
  };
  readonly capability_gaps: readonly CapabilityGap[];
  readonly checkpoint_required: boolean;
  readonly human_approval_default: boolean | null;
  readonly publish_disabled: boolean;
  readonly path_state: "mapped" | "halted";
}

export interface PipelineMapping {
  readonly pipeline: string;
  readonly version: string;
  readonly stage_order: readonly string[];
  readonly steps: readonly StageMapping[];
  readonly halted: boolean;
  readonly halt_reason: string | null;
  readonly unknown_steps: readonly string[];
  readonly disabled_steps: readonly string[];
}

export interface TaskRoute {
  readonly schema: typeof TASK_ROUTE_SCHEMA;
  readonly task_type: TaskType;
  readonly task_label: string;
  readonly task_note: string;
  readonly pinned_sha: string;
  readonly observed_sha: string | null;
  readonly sha_matches: boolean;
  readonly vendor_tree_dirty: boolean;
  readonly reuse_of_previous_results: "allowed" | "refused";
  readonly ok: boolean;
  readonly pipelines: readonly PipelineMapping[];
  readonly capability_gaps: readonly CapabilityGap[];
  readonly upstream_digests: UpstreamReadResult["digests"] | null;
  readonly guardrails: BridgeGuardrails;
}

export type UpstreamReadOutcome =
  | { readonly ok: true; readonly read: UpstreamReadResult }
  | { readonly ok: false; readonly gaps: readonly CapabilityGap[] };

export interface PipelineBridgeOptions {
  readonly repoRoot: string;
  readonly vendorDir?: string;
  readonly pythonExecutable?: string;
  readonly timeoutMs?: number;
  readonly maxOutputBytes?: number;
  readonly runCommand?: UpstreamCommandRunner;
}

function gap(
  code: string,
  detail: string,
  recovery: string,
  pipeline: string | null = null,
  stage: string | null = null,
  tool: string | null = null,
  recoverable = true,
): CapabilityGap {
  return { code, detail, recoverable, recovery, pipeline, stage, tool };
}

function lookupPolicy(step: string): StagePolicyEntry | null {
  return KNOWN_STAGE_POLICIES[step] ?? KNOWN_SUB_STAGE_POLICIES[step] ?? null;
}

interface StepEntry {
  readonly step: string;
  readonly stage: UpstreamStage;
  readonly sub: UpstreamSubStage | null;
}

function enumerateSteps(manifest: UpstreamPipelineManifest): StepEntry[] {
  const steps: StepEntry[] = [];
  for (const stage of manifest.stages) {
    steps.push({ step: stage.name, stage, sub: null });
    for (const sub of stage.sub_stages) {
      steps.push({ step: stage.name + "." + sub.name, stage, sub });
    }
  }
  return steps;
}

function stepTools(entry: StepEntry): string[] {
  const source = entry.sub
    ? [...entry.sub.tools_available]
    : [
        ...entry.stage.tools_available,
        ...entry.stage.required_tools,
        ...entry.stage.optional_tools,
        ...entry.stage.preferred_tools,
        ...entry.stage.fallback_tools,
      ];
  return [...new Set(source)].sort();
}

function isPublishStep(step: string): boolean {
  return step === PUBLISH_STEP_PREFIX || step.startsWith(PUBLISH_STEP_PREFIX + ".");
}

/** 单条管线的 stage 映射；未知步骤立即停该路径，其后步骤不再评估。 */
export function buildPipelineMapping(manifest: UpstreamPipelineManifest): PipelineMapping {
  const steps: StageMapping[] = [];
  const unknownSteps: string[] = [];
  const disabledSteps: string[] = [];
  let halted = false;
  let haltReason: string | null = null;
  let order = 0;

  for (const entry of enumerateSteps(manifest)) {
    order += 1;
    const policy = lookupPolicy(entry.step);
    const publishDisabled = isPublishStep(entry.step);
    if (publishDisabled) disabledSteps.push(entry.step);
    const tools = stepTools(entry);
    const approvedTools: string[] = [];
    const blockedTools: BlockedTool[] = [];
    const stepGaps: CapabilityGap[] = [];
    for (const tool of tools) {
      const decision = decideTool(tool);
      if (decision.approved) approvedTools.push(tool);
      else blockedTools.push({ tool, classification: decision.classification, reason: decision.reason });
      if (decision.classification === "unclassified") {
        stepGaps.push(gap(
          "UNCLASSIFIED_TOOL",
          "上游步骤 " + entry.step + " 引用未登记工具 " + tool + "，默认拒绝。",
          "由 MAIN 登记该工具的分类与批准参数后重跑映射。",
          manifest.name,
          entry.step,
          tool,
        ));
      }
    }
    if (entry.sub === null) {
      for (const required of entry.stage.required_tools) {
        if (!decideTool(required).approved) {
          stepGaps.push(gap(
            "REQUIRED_TOOL_UNAVAILABLE",
            "上游步骤 " + entry.step + " 的必需工具 " + required + " 本包不批准调用。",
            "使用本地替代或由 MAIN 另行批准后实施；本包不调用。",
            manifest.name,
            entry.step,
            required,
          ));
        }
      }
    }

    let disposition: StageDisposition;
    let reason: string;
    let localReplacement: string | null;
    let localDependencies: readonly string[];
    let pathState: "mapped" | "halted";

    if (policy === null) {
      halted = true;
      unknownSteps.push(entry.step);
      haltReason = "未知步骤 " + entry.step + "：未登记策略，停该路径。";
      disposition = "halted";
      reason = haltReason;
      localReplacement = null;
      localDependencies = [];
      pathState = "halted";
      stepGaps.push(gap(
        "UNKNOWN_STEP",
        "管线 " + manifest.name + " 出现未登记步骤 " + entry.step + "，该路径停止。",
        "由 MAIN 登记该步骤的复用/替代/跳过策略后重跑映射。",
        manifest.name,
        entry.step,
      ));
    } else if (halted) {
      pathState = "halted";
      if (publishDisabled) {
        disposition = "skip";
        reason = policy.reason + "（该路径已在未知步骤处停止，publish 仍一律禁用。）";
      } else {
        disposition = "halted";
        reason = "该路径已在未知步骤处停止，本步骤未评估；原定处置为" + DISPOSITION_LABELS[policy.disposition] + "。";
      }
      localReplacement = policy.local_replacement;
      localDependencies = policy.local_dependencies;
    } else {
      pathState = "mapped";
      disposition = policy.disposition;
      const note = PIPELINE_STAGE_NOTES[manifest.name]?.[entry.stage.name];
      reason = note ? policy.reason + " 补充：" + note : policy.reason;
      localReplacement = policy.local_replacement;
      localDependencies = policy.local_dependencies;
      if (policy.disposition === "skip" && entry.step === "research") {
        stepGaps.push(gap(
          "LOCAL_EVIDENCE_ONLY",
          "上游 research 依赖外联检索，本包改用本地素材与既有证据。",
          "由 MAIN 提供本地证据或另行批准联网检索；本包不触网。",
          manifest.name,
          entry.step,
        ));
      }
    }

    steps.push({
      pipeline: manifest.name,
      step: entry.step,
      order,
      upstream_skill: entry.sub === null ? entry.stage.skill : null,
      upstream_tools: tools,
      approved_tools: approvedTools,
      blocked_tools: blockedTools,
      disposition,
      disposition_label: DISPOSITION_LABELS[disposition],
      reason,
      local_replacement: localReplacement,
      dependencies: {
        upstream_artifacts_in: entry.sub === null ? entry.stage.required_artifacts_in : [],
        local: localDependencies,
      },
      capability_gaps: stepGaps,
      checkpoint_required: entry.sub === null ? entry.stage.checkpoint_required : false,
      human_approval_default: entry.sub === null ? entry.stage.human_approval_default : entry.sub.human_approval_default,
      publish_disabled: publishDisabled,
      path_state: pathState,
    });
  }

  return {
    pipeline: manifest.name,
    version: manifest.version,
    stage_order: manifest.stage_order,
    steps,
    halted,
    halt_reason: haltReason,
    unknown_steps: unknownSteps,
    disabled_steps: disabledSteps,
  };
}

/** 六条管线的完整映射，用于回放与交接。 */
export function buildAllPipelineMappings(read: UpstreamReadResult): PipelineMapping[] {
  const mappings: PipelineMapping[] = [];
  for (const name of SUPPORTED_PIPELINES) {
    const manifest = read.pipelines.find((item) => item.name === name);
    if (manifest) mappings.push(buildPipelineMapping(manifest));
  }
  return mappings;
}

function collectPipelineGaps(mappings: readonly PipelineMapping[]): CapabilityGap[] {
  const gaps: CapabilityGap[] = [];
  for (const mapping of mappings) {
    for (const step of mapping.steps) {
      for (const item of step.capability_gaps) gaps.push(item);
    }
    const blocked = new Set<string>();
    for (const step of mapping.steps) {
      for (const tool of step.blocked_tools) blocked.add(tool.tool);
    }
    if (blocked.size > 0) {
      gaps.push(gap(
        "BLOCKED_UPSTREAM_TOOLS",
        "管线 " + mapping.pipeline + " 有 " + blocked.size + " 个上游工具本包不调用：" + [...blocked].sort().join(", ") + "。",
        "按 stage 的替代处置使用本地能力；需要上游工具时由 MAIN 另行批准。",
        mapping.pipeline,
      ));
    }
  }
  return gaps;
}

export function decideReuse(
  previous: TaskRoute | undefined,
  read: UpstreamReadResult,
): { readonly allowed: boolean; readonly reason: string } {
  if (read.head_sha !== PINNED_UPSTREAM_SHA) {
    return { allowed: false, reason: "上游 SHA 与固定值不一致，拒绝沿用旧结果。" };
  }
  if (read.tree_dirty) {
    return { allowed: false, reason: "上游工作树存在未提交差异，拒绝沿用旧结果。" };
  }
  if (previous && (previous.observed_sha !== read.head_sha || previous.pinned_sha !== PINNED_UPSTREAM_SHA)) {
    return { allowed: false, reason: "既有路线来自不同上游版本，拒绝沿用旧结果。" };
  }
  return { allowed: true, reason: "上游版本与固定值一致，本次读取可作为映射依据。" };
}

/** 纯函数：由读取结果与任务类型生成路线，不产生任何副作用。 */
export function buildTaskRoute(
  taskType: TaskType,
  outcome: UpstreamReadOutcome,
  previous?: TaskRoute,
): TaskRoute {
  const guardrails = describeGuardrails();
  const base = {
    schema: TASK_ROUTE_SCHEMA,
    task_type: taskType,
    task_label: TASK_TYPE_LABELS[taskType],
    task_note: TASK_TYPE_NOTES[taskType],
    pinned_sha: PINNED_UPSTREAM_SHA,
    guardrails,
  } as const;

  if (!outcome.ok) {
    return {
      ...base,
      observed_sha: null,
      sha_matches: false,
      vendor_tree_dirty: false,
      reuse_of_previous_results: "refused",
      ok: false,
      pipelines: [],
      capability_gaps: outcome.gaps,
      upstream_digests: null,
    };
  }

  const read = outcome.read;
  const gaps: CapabilityGap[] = [];
  const shaMatches = read.head_sha === PINNED_UPSTREAM_SHA;
  if (!shaMatches) {
    gaps.push(gap(
      "UPSTREAM_SHA_DRIFT",
      "上游 SHA 为 " + read.head_sha + "，与固定值 " + PINNED_UPSTREAM_SHA + " 不一致。",
      "核对上游版本并更新固定 SHA 后重跑；不得沿用旧映射结果。",
    ));
  }
  if (read.tree_dirty) {
    gaps.push(gap(
      "VENDOR_TREE_DIRTY",
      "上游工作树存在未提交差异：" + read.dirty_entries.slice(0, 5).join(" | ") + "。",
      "先恢复上游工作树到固定提交，再重跑映射。",
    ));
  }
  const reuse = decideReuse(previous, read);
  if (!reuse.allowed) {
    gaps.push(gap("REUSE_REFUSED", reuse.reason, "按固定 SHA 重新只读读取后再生成映射。"));
  }

  const wanted = TASK_TYPE_PIPELINES[taskType];
  const pipelines: PipelineMapping[] = [];
  if (reuse.allowed) {
    for (const name of wanted) {
      const manifest = read.pipelines.find((item) => item.name === name);
      if (!manifest) {
        gaps.push(gap(
          "PIPELINE_MANIFEST_MISSING",
          "上游未返回任务所需的管线 " + name + "。",
          "核对上游 pipeline_defs 后重跑。",
          name,
        ));
        continue;
      }
      pipelines.push(buildPipelineMapping(manifest));
    }
    gaps.push(...collectPipelineGaps(pipelines));
  }

  const haltedAny = pipelines.some((item) => item.halted);
  const missingManifest = gaps.some((item) => item.code === "PIPELINE_MANIFEST_MISSING");

  return {
    ...base,
    observed_sha: read.head_sha,
    sha_matches: shaMatches,
    vendor_tree_dirty: read.tree_dirty,
    reuse_of_previous_results: reuse.allowed ? "allowed" : "refused",
    ok: reuse.allowed && !haltedAny && !missingManifest,
    pipelines,
    capability_gaps: gaps,
    upstream_digests: read.digests,
  };
}

export class PipelineBridge {
  readonly vendorDir: string;
  private readonly pythonExecutable: string;
  private readonly timeoutMs: number;
  private readonly maxOutputBytes: number;
  private readonly runCommand: UpstreamCommandRunner | undefined;

  constructor(options: PipelineBridgeOptions) {
    this.vendorDir = resolve(options.vendorDir ?? resolve(options.repoRoot, "vendor", "OpenMontage"));
    this.pythonExecutable = options.pythonExecutable ?? "python3";
    this.timeoutMs = options.timeoutMs ?? 30_000;
    this.maxOutputBytes = options.maxOutputBytes ?? 4 * 1024 * 1024;
    this.runCommand = options.runCommand;
  }

  /** 只读读取上游六条管线；失败时返回可恢复缺口，不抛错、不外发。 */
  async read(): Promise<UpstreamReadOutcome> {
    const readerOptions: UpstreamReaderOptions = {
      vendorDir: this.vendorDir,
      pythonExecutable: this.pythonExecutable,
      timeoutMs: this.timeoutMs,
      maxOutputBytes: this.maxOutputBytes,
      ...(this.runCommand ? { runCommand: this.runCommand } : {}),
    };
    try {
      const read = await readUpstreamPipelines(readerOptions);
      return { ok: true, read };
    } catch (error) {
      if (error instanceof UpstreamReadError) {
        return {
          ok: false,
          gaps: [gap(error.code, error.message, "修复上游只读读取条件后重跑；不得沿用旧映射结果。")],
        };
      }
      return {
        ok: false,
        gaps: [gap("UPSTREAM_READ_UNEXPECTED", error instanceof Error ? error.message : String(error), "排查后重跑；不得沿用旧映射结果。")],
      };
    }
  }

  async route(taskType: TaskType, options: { readonly previous?: TaskRoute } = {}): Promise<TaskRoute> {
    const outcome = await this.read();
    return buildTaskRoute(taskType, outcome, options.previous);
  }

  async describeAllPipelines(): Promise<{ readonly ok: boolean; readonly mappings: readonly PipelineMapping[]; readonly gaps: readonly CapabilityGap[]; readonly observed_sha: string | null }> {
    const outcome = await this.read();
    if (!outcome.ok) return { ok: false, mappings: [], gaps: outcome.gaps, observed_sha: null };
    const reuse = decideReuse(undefined, outcome.read);
    if (!reuse.allowed) {
      return {
        ok: false,
        mappings: [],
        gaps: [gap("REUSE_REFUSED", reuse.reason, "按固定 SHA 重新只读读取后再生成映射。")],
        observed_sha: outcome.read.head_sha,
      };
    }
    const mappings = buildAllPipelineMappings(outcome.read);
    return { ok: true, mappings, gaps: collectPipelineGaps(mappings), observed_sha: outcome.read.head_sha };
  }
}

export { PINNED_UPSTREAM_SHA, SUPPORTED_PIPELINES };
export type { SupportedPipeline, TaskType };
