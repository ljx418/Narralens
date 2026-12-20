/**
 * NL-020 · 只读预检与五步计划（C01 / C02 / C09 / C11 / C12）。
 *
 * 把「原料目录 + 一句目标」映射到已发现的 Host 能力，产出可核对的操作计划。
 *
 * 硬约束：
 *   - 只读：只读目录、读索引、算摘要；不写工程、不创建作业、不改原片、不触网、不付费；
 *   - fail closed：未知能力、权利 UNKNOWN 且无授权、越界路径、写入范围越界、
 *     正式写入或建作业请求，一律拒绝或降级，并给可恢复原因；禁止静默替代；
 *   - 重复请求不重复创建：同指纹请求只允许恢复既有作业，本模块从不创建作业；
 *   - 授权判定镜像 NL-017 resolveAuthorization 的规则（该函数未导出，此处按同一规则
 *     重新实现，不修改 NL-017 语义）：外部授权须绑定源摘要、scope 为 edit-selection、
 *     证据路径非空且证据摘要为 64 位十六进制；索引权利须 recorded 且带可核对证据。
 */

import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { lstat, readFile, readdir, realpath, stat } from "node:fs/promises";
import { extname, isAbsolute, join, parse, resolve, sep } from "node:path";

import { exposedToolNames } from "../../narralens-lib/lib/agent-registry.js";
import {
  TASK_TYPES,
  TASK_TYPE_LABELS,
  TASK_TYPE_PIPELINES,
  type TaskType,
} from "../../../src/adapters/openmontage/pipeline-stage-policy.js";
import {
  MEDIA_EXTENSIONS,
  type SegmentIndex,
  type SourceRecord,
} from "../../../src/host/assets/segment-index.js";
import {
  parseSegmentIndex,
  type SourceAuthorization,
} from "../../../src/host/creative/edit-proposal.js";
import {
  findCapability,
  type AutoEditGap,
  type CapabilityReport,
} from "./capability-discovery.js";

export const AUTO_EDIT_PREFLIGHT_SCHEMA = "narralens.auto_edit.preflight@1";
export const AUTO_EDIT_REQUEST_KEYS = [
  "source_dir",
  "goal",
  "allowed_roots",
  "write_roots",
  "task_type",
  "excluded_names",
  "index_path",
  "authorizations",
  "required_capabilities",
  "prior_requests",
  "formal_write_requested",
  "create_job_requested",
] as const;

const SHA256_PATTERN = /^[a-f0-9]{64}$/u;
const MAX_GOAL_LENGTH = 500;
const DEFAULT_MAX_ENTRIES = 5_000;
const DEFAULT_MAX_DIGEST_BYTES = 1024 * 1024 * 1024;

/** 仓库内禁止作为写入目标的路径（相对仓库根）。 */
export const FORBIDDEN_WRITE_PREFIXES = [
  "src/host",
  "src/mcp",
  "contracts",
  "vendor",
  "docs/process",
  ".git",
] as const;

export interface PriorRequest {
  readonly fingerprint: string;
  readonly project_id: string;
  readonly revision: string | null;
  readonly run_id: string | null;
  readonly job_id: string | null;
  readonly last_successful_step: string | null;
}

export interface AutoEditRequest {
  readonly source_dir: string;
  readonly goal: string;
  readonly allowed_roots: readonly string[];
  readonly write_roots: readonly string[];
  readonly task_type?: TaskType;
  readonly excluded_names?: readonly string[];
  readonly index_path?: string;
  readonly authorizations?: readonly SourceAuthorization[];
  readonly required_capabilities?: readonly string[];
  readonly prior_requests?: readonly PriorRequest[];
  readonly formal_write_requested?: boolean;
  readonly create_job_requested?: boolean;
}

export interface PreflightOptions {
  readonly repoRoot: string;
  readonly report: CapabilityReport;
  readonly maxEntries?: number;
  readonly maxDigestBytes?: number;
}

export interface PreflightCheck {
  readonly id: string;
  readonly status: "pass" | "degraded" | "fail";
  readonly detail: string;
}

export interface PreflightSource {
  readonly relative_path: string;
  readonly bytes: number;
  readonly source_id: string | null;
  readonly sha256: string | null;
  readonly digest_verified: boolean;
  readonly rights_state: "UNKNOWN" | "recorded" | "not_indexed";
  readonly authorization: "EXTERNAL_GRANT" | "INDEX_RIGHTS_RECORDED" | "NONE";
  readonly usable: boolean;
  readonly reason: string | null;
}

export interface NextAction {
  readonly step: "预检" | "执行" | "恢复" | "局改" | "交付";
  readonly intent: string;
  readonly tools: readonly string[];
  readonly blocked: boolean;
  readonly blocked_reason: string | null;
}

export interface PreflightResult {
  readonly schema: typeof AUTO_EDIT_PREFLIGHT_SCHEMA;
  readonly request_fingerprint: string;
  readonly decision: "proceed" | "resume" | "degraded" | "refuse";
  readonly task_type: TaskType | null;
  readonly task_type_source: "explicit" | "inferred" | "unknown";
  readonly pipelines: readonly string[];
  readonly checks: readonly PreflightCheck[];
  readonly gaps: readonly AutoEditGap[];
  readonly sources: readonly PreflightSource[];
  readonly usable_source_count: number;
  readonly capabilities_used: readonly string[];
  readonly next_actions: readonly NextAction[];
  readonly resume_of: PriorRequest | null;
  readonly creates_job: false;
  readonly writes_formal_project: false;
  readonly side_effects: "none";
}

export interface ResumeState {
  readonly project_id: string;
  readonly revision: string | null;
  readonly run_id: string | null;
  readonly job_id: string | null;
  readonly source_digests: Readonly<Record<string, string>>;
}

export interface ResumeVerdict {
  readonly consistent: boolean;
  readonly mismatches: readonly string[];
  readonly gap: AutoEditGap | null;
}

function gap(code: string, detail: string, recovery: string, recoverable = true): AutoEditGap {
  return { code, detail, recoverable, recovery };
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function asStringArray(value: unknown, label: string, errors: string[]): readonly string[] {
  if (!Array.isArray(value) || !value.every((item) => typeof item === "string" && item.length > 0)) {
    errors.push(label + " 必须是非空字符串数组");
    return [];
  }
  return value as readonly string[];
}

/**
 * 参数合法性：未知字段一律拒绝（与 Host「unknown fields are rejected」一致）。
 */
export function parseAutoEditRequest(value: unknown): { ok: true; request: AutoEditRequest } | { ok: false; errors: string[] } {
  const errors: string[] = [];
  if (!isPlainObject(value)) return { ok: false, errors: ["请求不是对象"] };
  const known = new Set<string>(AUTO_EDIT_REQUEST_KEYS);
  for (const key of Object.keys(value)) {
    if (!known.has(key)) errors.push("未知字段：" + key);
  }
  const sourceDir = value["source_dir"];
  if (typeof sourceDir !== "string" || sourceDir.length === 0) errors.push("source_dir 必须是非空字符串");
  const goal = value["goal"];
  if (typeof goal !== "string" || goal.trim().length === 0) errors.push("goal 必须是非空字符串");
  else if (goal.length > MAX_GOAL_LENGTH) errors.push("goal 超过 " + MAX_GOAL_LENGTH + " 字符");
  else if (/[\u0000-\u001f]/u.test(goal)) errors.push("goal 含控制字符");

  const allowedRoots = asStringArray(value["allowed_roots"], "allowed_roots", errors);
  const writeRoots = asStringArray(value["write_roots"], "write_roots", errors);

  let taskType: TaskType | undefined;
  if (value["task_type"] !== undefined) {
    const raw = value["task_type"];
    if (typeof raw !== "string" || !(TASK_TYPES as readonly string[]).includes(raw)) {
      errors.push("task_type 必须是 " + TASK_TYPES.join(" / ") + " 之一");
    } else {
      taskType = raw as TaskType;
    }
  }

  let excludedNames: readonly string[] | undefined;
  if (value["excluded_names"] !== undefined) {
    excludedNames = asStringArray(value["excluded_names"], "excluded_names", errors);
  }

  let indexPath: string | undefined;
  if (value["index_path"] !== undefined) {
    if (typeof value["index_path"] !== "string" || value["index_path"].length === 0) {
      errors.push("index_path 必须是非空字符串");
    } else {
      indexPath = value["index_path"];
    }
  }

  let authorizations: readonly SourceAuthorization[] | undefined;
  if (value["authorizations"] !== undefined) {
    const raw = value["authorizations"];
    if (!Array.isArray(raw)) {
      errors.push("authorizations 必须是数组");
    } else {
      for (const [position, entry] of raw.entries()) {
        if (!isPlainObject(entry)) {
          errors.push("authorizations[" + position + "] 不是对象");
          continue;
        }
        for (const key of ["source_id", "sha256", "scope", "granted_by", "evidence_path", "evidence_sha256"]) {
          if (typeof entry[key] !== "string") errors.push("authorizations[" + position + "]." + key + " 缺失");
        }
      }
      authorizations = raw as readonly SourceAuthorization[];
    }
  }

  let requiredCapabilities: readonly string[] | undefined;
  if (value["required_capabilities"] !== undefined) {
    requiredCapabilities = asStringArray(value["required_capabilities"], "required_capabilities", errors);
  }

  let priorRequests: readonly PriorRequest[] | undefined;
  if (value["prior_requests"] !== undefined) {
    const raw = value["prior_requests"];
    if (!Array.isArray(raw)) {
      errors.push("prior_requests 必须是数组");
    } else {
      for (const [position, entry] of raw.entries()) {
        if (!isPlainObject(entry) || typeof entry["fingerprint"] !== "string" || typeof entry["project_id"] !== "string") {
          errors.push("prior_requests[" + position + "] 缺少 fingerprint 或 project_id");
        }
      }
      priorRequests = raw as readonly PriorRequest[];
    }
  }

  for (const key of ["formal_write_requested", "create_job_requested"] as const) {
    const raw = value[key];
    if (raw !== undefined && typeof raw !== "boolean") errors.push(key + " 必须是布尔值");
  }

  if (errors.length > 0) return { ok: false, errors };

  const request: AutoEditRequest = {
    source_dir: sourceDir as string,
    goal: goal as string,
    allowed_roots: allowedRoots,
    write_roots: writeRoots,
    ...(taskType === undefined ? {} : { task_type: taskType }),
    ...(excludedNames === undefined ? {} : { excluded_names: excludedNames }),
    ...(indexPath === undefined ? {} : { index_path: indexPath }),
    ...(authorizations === undefined ? {} : { authorizations }),
    ...(requiredCapabilities === undefined ? {} : { required_capabilities: requiredCapabilities }),
    ...(priorRequests === undefined ? {} : { prior_requests: priorRequests }),
    ...(typeof value["formal_write_requested"] === "boolean"
      ? { formal_write_requested: value["formal_write_requested"] as boolean }
      : {}),
    ...(typeof value["create_job_requested"] === "boolean"
      ? { create_job_requested: value["create_job_requested"] as boolean }
      : {}),
  };
  return { ok: true, request };
}

const GOAL_KEYWORDS: Readonly<Record<TaskType, readonly string[]>> = {
  long_talk_clip_split: ["拆条", "长口播", "口播拆", "clip"],
  interview_talk: ["访谈", "采访", "对话", "多人"],
  travel_food: ["旅行", "旅游", "美食", "探店", "吃播", "海边", "vlog"],
  beat_style_reference: ["卡点", "节奏", "风格参考", "参考片"],
  narration_over_footage: ["旁白", "配音", "补述"],
};

/** 目标 → 任务类型。命中多类或零类都不猜：返回未确定，由人指定。 */
export function inferTaskType(goal: string): { ok: true; task_type: TaskType } | { ok: false; matched: readonly TaskType[] } {
  const normalized = goal.toLowerCase();
  const matched: TaskType[] = [];
  for (const taskType of TASK_TYPES) {
    if (GOAL_KEYWORDS[taskType].some((keyword) => normalized.includes(keyword.toLowerCase()))) {
      matched.push(taskType);
    }
  }
  const first = matched[0];
  if (matched.length === 1 && first !== undefined) return { ok: true, task_type: first };
  return { ok: false, matched };
}

export interface ScannedEntry {
  readonly relative_path: string;
  readonly bytes: number;
  readonly kind: "media" | "other" | "symlink" | "excluded";
}

export interface ScanResult {
  readonly root: string;
  readonly entries: readonly ScannedEntry[];
  readonly truncated: boolean;
}

/**
 * 有界只读清点：不跟随符号链接、不进入被排除的目录名、超出上限即截断并如实标记。
 */
export async function scanSourceDirectory(
  root: string,
  options: { readonly excludedNames?: readonly string[]; readonly maxEntries?: number } = {},
): Promise<ScanResult> {
  const excluded = new Set(options.excludedNames ?? []);
  const maxEntries = options.maxEntries ?? DEFAULT_MAX_ENTRIES;
  const entries: ScannedEntry[] = [];
  let truncated = false;

  const walk = async (directory: string, prefix: string): Promise<void> => {
    if (truncated) return;
    const names = (await readdir(directory)).sort();
    for (const name of names) {
      if (entries.length >= maxEntries) {
        truncated = true;
        return;
      }
      const absolute = resolve(directory, name);
      const relativePath = prefix === "" ? name : prefix + "/" + name;
      if (excluded.has(name)) {
        entries.push({ relative_path: relativePath, bytes: 0, kind: "excluded" });
        continue;
      }
      const facts = await lstat(absolute);
      if (facts.isSymbolicLink()) {
        entries.push({ relative_path: relativePath, bytes: facts.size, kind: "symlink" });
      } else if (facts.isDirectory()) {
        await walk(absolute, relativePath);
      } else if (facts.isFile()) {
        const extension = extname(name).replace(".", "").toLowerCase();
        entries.push({
          relative_path: relativePath,
          bytes: facts.size,
          kind: MEDIA_EXTENSIONS.has(extension) ? "media" : "other",
        });
      } else {
        entries.push({ relative_path: relativePath, bytes: facts.size, kind: "other" });
      }
    }
  };

  await walk(root, "");
  return { root, entries, truncated };
}

async function sha256OfFile(path: string): Promise<string> {
  return await new Promise<string>((resolvePromise, reject) => {
    const hash = createHash("sha256");
    const stream = createReadStream(path);
    stream.on("data", (chunk: Buffer | string) => {
      hash.update(chunk);
    });
    stream.on("error", (error: Error) => {
      reject(error);
    });
    stream.on("end", () => {
      resolvePromise(hash.digest("hex"));
    });
  });
}

function isInside(root: string, candidate: string): boolean {
  const normalizedRoot = root.endsWith(sep) ? root : root + sep;
  return candidate === root || candidate.startsWith(normalizedRoot);
}

/**
 * 授权判定：镜像 NL-017 的规则，不修改其语义。
 */
export function resolveSourceAuthorization(
  source: SourceRecord,
  grants: readonly SourceAuthorization[],
): { ok: true; basis: "EXTERNAL_GRANT" | "INDEX_RIGHTS_RECORDED" } | { ok: false; code: string; detail: string; recovery: string } {
  const grant = grants.find((entry) => entry.source_id === source.source_id);
  if (grant !== undefined) {
    if (grant.sha256 !== source.sha256) {
      return {
        ok: false,
        code: "AUTHORIZATION_DIGEST_MISMATCH",
        detail: "授权记录绑定的摘要 " + grant.sha256 + " 与索引中的源摘要 " + source.sha256 + " 不一致",
        recovery: "源变化后重新取得授权记录；不得沿用旧授权。",
      };
    }
    if (grant.scope !== "edit-selection") {
      return {
        ok: false,
        code: "AUTHORIZATION_SCOPE_INVALID",
        detail: "授权范围必须是 edit-selection，实际为 " + grant.scope,
        recovery: "取得 edit-selection 范围的授权记录后重试。",
      };
    }
    if (grant.evidence_path.length === 0 || !SHA256_PATTERN.test(grant.evidence_sha256)) {
      return {
        ok: false,
        code: "AUTHORIZATION_EVIDENCE_MISSING",
        detail: "授权记录缺少可核对的证据路径或证据摘要",
        recovery: "补齐授权证据后重试。",
      };
    }
    return { ok: true, basis: "EXTERNAL_GRANT" };
  }
  if (
    source.rights.state === "recorded"
    && source.rights.evidence_path !== null
    && source.rights.evidence_sha256 !== null
    && SHA256_PATTERN.test(source.rights.evidence_sha256)
  ) {
    return { ok: true, basis: "INDEX_RIGHTS_RECORDED" };
  }
  if (source.rights.state === "UNKNOWN") {
    return {
      ok: false,
      code: "RIGHTS_UNKNOWN_NOT_AUTHORIZED",
      detail: "源 " + source.source_id + " 在索引中的权利状态为 UNKNOWN，且没有外部授权记录",
      recovery: "取得绑定该源摘要的授权记录后再引用；UNKNOWN 不得当作已授权。",
    };
  }
  return {
    ok: false,
    code: "UNAUTHORIZED_REFERENCE",
    detail: "源 " + source.source_id + " 没有可用的授权记录",
    recovery: "补充绑定该源摘要的授权记录后再引用。",
  };
}

function isNonRealMaterial(source: SourceRecord): boolean {
  return source.origin.label.toUpperCase().includes("FIXTURE");
}

/**
 * 写入根的祖先链核对：只接受可逐级确认为真实目录的路径。
 * - 任一已存在的组件是符号链接 → 拒绝（resolve 不会展开链接，链接可把写入引到范围之外）；
 * - 任一组件无法确认（lstat 报非 ENOENT 错误）→ 拒绝；
 * - 末尾尚未创建的子目录允许：其最近的已存在祖先必须已确认为真实目录。
 */
export async function verifyWriteRootAncestors(
  absolute: string,
): Promise<{ ok: true } | { ok: false; reason: string }> {
  let current = parse(absolute).root;
  if (!isAbsolute(absolute)) return { ok: false, reason: "写入根必须为绝对路径" };
  const segments = absolute.slice(current.length).split(sep).filter(Boolean);
  for (const segment of segments) {
    current = join(current, segment);
    let facts;
    try {
      facts = await lstat(current);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return { ok: true };
      return {
        ok: false,
        reason: "无法确认路径 " + current + "：" + (error instanceof Error ? error.message : String(error)),
      };
    }
    if (facts.isSymbolicLink()) return { ok: false, reason: "路径或其祖先是符号链接：" + current };
    if (!facts.isDirectory()) return { ok: false, reason: "路径或其祖先不是目录：" + current };
  }
  return { ok: true };
}

/**
 * 请求指纹：同一请求重复到达时用于识别既有作业，避免重复创建。
 * 授权记录纳入证据路径、证据摘要、范围、授予人与非真实素材许可，
 * 授权列表与写入根都按规范串排序，指纹与输入顺序无关。
 */
export function requestFingerprint(parts: {
  readonly source_dir: string;
  readonly goal: string;
  readonly task_type: TaskType | null;
  readonly write_roots: readonly string[];
  readonly index_sha256: string | null;
  readonly authorization_digests?: readonly string[];
  readonly authorizations?: readonly SourceAuthorization[];
}): string {
  const authorizationRecords = (parts.authorizations ?? []).map((grant) => JSON.stringify({
    source_id: grant.source_id,
    sha256: grant.sha256,
    scope: grant.scope,
    granted_by: grant.granted_by,
    evidence_path: grant.evidence_path,
    evidence_sha256: grant.evidence_sha256,
    allows_non_real_material: grant.allows_non_real_material === true,
  }));
  const canonical = JSON.stringify({
    v: 2,
    source_dir: parts.source_dir,
    goal: parts.goal.trim(),
    task_type: parts.task_type,
    write_roots: [...parts.write_roots].sort(),
    index_sha256: parts.index_sha256,
    authorization_records: authorizationRecords.sort(),
    authorization_digests: [...(parts.authorization_digests ?? [])].sort(),
  });
  return createHash("sha256").update(canonical).digest("hex");
}

/**
 * 恢复一致性：中断后必须先读回项目、修订与作业，全部一致才允许恢复。
 */
export function checkResumeConsistency(expected: ResumeState, observed: ResumeState): ResumeVerdict {
  const mismatches: string[] = [];
  if (expected.project_id !== observed.project_id) {
    mismatches.push("project_id 不一致：" + expected.project_id + " ≠ " + observed.project_id);
  }
  if (expected.revision !== observed.revision) {
    mismatches.push("revision 不一致：" + String(expected.revision) + " ≠ " + String(observed.revision));
  }
  if (expected.run_id !== observed.run_id) {
    mismatches.push("run_id 不一致：" + String(expected.run_id) + " ≠ " + String(observed.run_id));
  }
  if (expected.job_id !== observed.job_id) {
    mismatches.push("job_id 不一致：" + String(expected.job_id) + " ≠ " + String(observed.job_id));
  }
  for (const [sourceId, digest] of Object.entries(expected.source_digests)) {
    const seen = observed.source_digests[sourceId];
    if (seen !== digest) {
      mismatches.push("源 " + sourceId + " 摘要不一致：" + digest + " ≠ " + String(seen));
    }
  }
  if (mismatches.length === 0) return { consistent: true, mismatches, gap: null };
  return {
    consistent: false,
    mismatches,
    gap: gap(
      "RESUME_STATE_MISMATCH",
      "读回的项目、修订或作业与交接记录不一致：" + mismatches.join("；"),
      "以读回的事实为准重新准备受影响片段；不得在不一致状态下 resume，也不得新建作业顶替。",
    ),
  };
}

function planNextActions(): readonly NextAction[] {
  const exposed = new Set(exposedToolNames());
  const build = (
    step: NextAction["step"],
    intent: string,
    tools: readonly string[],
    blockedReason: string | null,
  ): NextAction => {
    const missing = tools.filter((tool) => !exposed.has(tool));
    const blocked = blockedReason !== null || missing.length > 0;
    const reason = missing.length > 0
      ? "以下工具未在冻结注册表暴露：" + missing.join(", ")
      : blockedReason;
    return { step, intent, tools, blocked, blocked_reason: reason };
  };
  return [
    build("预检", "先发现能力与健康读数，再谈执行。", ["narralens_capabilities", "narralens_health_read"], null),
    build(
      "执行",
      "读回工程与工作流后准备运行；启动运行需要 trusted_ui 授权，本包不放行。",
      ["narralens_context_read", "narralens_workflow_read", "narralens_workflow_run_prepare", "narralens_workflow_run_start"],
      "workflow.run.authorize 属 trusted_ui，且正式工程写入受 B-NL018 阻塞；trusted_ui 确认、contracts 与 PreparedDraftVerifier 能力、目录写权限是独立必要条件，单一确认不解锁；不得代答。",
    ),
    build(
      "恢复",
      "中断后先读回项目、修订与作业，一致才恢复同一运行。",
      ["narralens_workflow_run_read", "narralens_job_read", "narralens_workflow_run_resume"],
      null,
    ),
    build(
      "局改",
      "只改指定镜头，保留其余镜头与锁；应用变更需要 change.approve。",
      ["narralens_change_prepare", "narralens_change_apply"],
      "change.approve 属 trusted_ui；无写权时只返回变更建议。",
    ),
    build("交付", "读回审片与交付事实，交付本地路径与未运行项。", ["narralens_review_read", "narralens_delivery_read"], null),
  ];
}

/**
 * 只读预检。不创建作业、不写工程、不改任何文件。
 */
export async function preflightAutoEdit(request: AutoEditRequest, options: PreflightOptions): Promise<PreflightResult> {
  const checks: PreflightCheck[] = [];
  const gaps: AutoEditGap[] = [];
  const sources: PreflightSource[] = [];
  const repoRoot = resolve(options.repoRoot);
  const maxEntries = options.maxEntries ?? DEFAULT_MAX_ENTRIES;
  const maxDigestBytes = options.maxDigestBytes ?? DEFAULT_MAX_DIGEST_BYTES;

  // 1) 参数与目标
  let taskType: TaskType | null = request.task_type ?? null;
  let taskTypeSource: PreflightResult["task_type_source"] = request.task_type === undefined ? "unknown" : "explicit";
  if (taskType === null) {
    const inferred = inferTaskType(request.goal);
    if (inferred.ok) {
      taskType = inferred.task_type;
      taskTypeSource = "inferred";
    } else {
      gaps.push(gap(
        "GOAL_TASK_TYPE_UNKNOWN",
        inferred.matched.length === 0
          ? "目标未命中任何已知任务类型。"
          : "目标同时命中多个任务类型：" + inferred.matched.join(" / "),
        "由人指定 task_type（" + TASK_TYPES.join(" / ") + "）后重跑；不得猜测或静默替代。",
      ));
    }
  }
  checks.push({
    id: "parameters",
    status: taskType === null ? "fail" : "pass",
    detail: taskType === null
      ? "任务类型未确定：" + request.goal
      : "任务类型 " + taskType + "（" + TASK_TYPE_LABELS[taskType] + "，来源 " + taskTypeSource + "）",
  });

  // 2) 能力
  const requiredCapabilities = request.required_capabilities ?? [];
  const capabilityFailures: string[] = [];
  for (const id of requiredCapabilities) {
    const capability = findCapability(options.report, id);
    if (capability === null) {
      capabilityFailures.push(id);
      gaps.push(gap(
        "CAPABILITY_UNKNOWN",
        "请求的能力未在发现清单中：" + id,
        "核对能力 id 或补齐该能力后重跑；禁止用其他能力静默替代。",
      ));
      continue;
    }
    if (!capability.callable) {
      capabilityFailures.push(id);
      gaps.push(gap(
        "CAPABILITY_NOT_CALLABLE",
        "能力 " + id + " 不可由 Agent 调用：" + capability.detail,
        "由人在工作台或原生编辑器完成该动作，再用只读工具读回结果。",
      ));
      continue;
    }
    if (capability.availability !== "available") {
      capabilityFailures.push(id);
      gaps.push(gap(
        "CAPABILITY_UNAVAILABLE",
        "能力 " + id + " 当前不可用：" + capability.evidence,
        "修复该能力后重跑；不得降级为未授权的替代路径。",
      ));
    }
  }
  checks.push({
    id: "capabilities",
    status: capabilityFailures.length > 0 ? "fail" : "pass",
    detail: capabilityFailures.length > 0
      ? "能力缺项：" + capabilityFailures.join(", ")
      : "所需能力 " + (requiredCapabilities.length === 0 ? "未显式指定（按任务类型推导）" : requiredCapabilities.join(", ")),
  });

  // 3) 目录与越界
  let sourceRoot: string | null = null;
  let scan: ScanResult | null = null;
  if (!isAbsolute(request.source_dir)) {
    gaps.push(gap("SOURCE_DIR_NOT_ABSOLUTE", "source_dir 必须是绝对路径：" + request.source_dir, "改为绝对路径后重跑。"));
  } else {
    try {
      sourceRoot = await realpath(request.source_dir);
    } catch (error) {
      gaps.push(gap(
        "SOURCE_DIR_UNREADABLE",
        "原料目录不可读：" + (error instanceof Error ? error.message : String(error)),
        "确认路径与权限后重跑；不得改用其他目录顶替。",
      ));
    }
  }
  if (sourceRoot !== null) {
    const facts = await stat(sourceRoot).catch(() => null);
    if (facts === null || !facts.isDirectory()) {
      gaps.push(gap("SOURCE_DIR_NOT_DIRECTORY", "source_dir 不是目录：" + sourceRoot, "提供可读的原料目录后重跑。"));
      sourceRoot = null;
    }
  }
  if (sourceRoot !== null) {
    const resolvedSource = sourceRoot;
    const allowed = request.allowed_roots.map((root) => resolve(root));
    if (!allowed.some((root) => isInside(root, resolvedSource))) {
      gaps.push(gap(
        "SOURCE_DIR_OUT_OF_SCOPE",
        "原料目录不在授权范围内：" + resolvedSource + "；授权范围：" + allowed.join(", "),
        "把目录纳入授权范围，或改用授权范围内的目录；不得越界读取。",
      ));
      sourceRoot = null;
    }
  }
  if (sourceRoot !== null) {
    scan = await scanSourceDirectory(sourceRoot, {
      ...(request.excluded_names === undefined ? {} : { excludedNames: request.excluded_names }),
      maxEntries,
    });
    if (scan.truncated) {
      gaps.push(gap(
        "SOURCE_SCAN_TRUNCATED",
        "目录清点超过上限 " + maxEntries + " 条，无法确认全部素材的权利状态。",
        "缩小目录、排除无关子目录或分批处理后重跑；不得在未清点完的情况下继续。",
      ));
    }
  }
  checks.push({
    id: "source_dir",
    status: sourceRoot === null || scan === null || scan.truncated ? "fail" : "pass",
    detail: sourceRoot === null
      ? "原料目录不可用：" + request.source_dir
      : "可读目录 " + sourceRoot + "，清点 " + String(scan?.entries.length ?? 0) + " 条",
  });

  // 4) 权利与授权
  let index: SegmentIndex | null = null;
  let indexSha: string | null = null;
  if (request.index_path !== undefined) {
    try {
      const text = await readFile(request.index_path, "utf8");
      indexSha = createHash("sha256").update(text).digest("hex");
      const parsed = parseSegmentIndex(JSON.parse(text));
      if (parsed.ok) {
        index = parsed.index;
      } else {
        gaps.push(gap(
          "INDEX_INVALID",
          "片段索引不合法：" + parsed.errors.join("；"),
          "用 NL-016 重新生成索引后重跑。",
        ));
      }
    } catch (error) {
      gaps.push(gap(
        "INDEX_UNREADABLE",
        "无法读取片段索引：" + (error instanceof Error ? error.message : String(error)),
        "提供可读的索引文件，或去掉 index_path 后按未登记素材处理（将全部隔离）。",
      ));
    }
  }
  const grants = request.authorizations ?? [];
  const byAbsolutePath = new Map<string, SourceRecord>();
  if (index !== null && sourceRoot !== null) {
    for (const source of index.sources) {
      byAbsolutePath.set(resolve(source.root, source.relative_path), source);
    }
  }
  if (scan !== null) {
    for (const entry of scan.entries) {
      if (entry.kind !== "media") continue;
      const absolute = resolve(scan.root, entry.relative_path);
      const record = byAbsolutePath.get(absolute);
      if (record === undefined) {
        sources.push({
          relative_path: entry.relative_path,
          bytes: entry.bytes,
          source_id: null,
          sha256: null,
          digest_verified: false,
          rights_state: "not_indexed",
          authorization: "NONE",
          usable: false,
          reason: "未在片段索引中登记，权利状态未知。",
        });
        continue;
      }
      if (record.status !== "indexed") {
        sources.push({
          relative_path: entry.relative_path,
          bytes: entry.bytes,
          source_id: record.source_id,
          sha256: record.sha256,
          digest_verified: false,
          rights_state: record.rights.state,
          authorization: "NONE",
          usable: false,
          reason: "索引状态为 " + record.status + "，不得引用。",
        });
        continue;
      }
      let digestVerified = false;
      if (entry.bytes > maxDigestBytes) {
        gaps.push(gap(
          "SOURCE_DIGEST_SKIPPED",
          "源 " + record.source_id + " 超过摘要上限 " + maxDigestBytes + " 字节，未核对摘要。",
          "提高上限或缩小范围后重跑；未核对摘要的源不得引用。",
        ));
      } else {
        const actual = await sha256OfFile(absolute).catch(() => null);
        if (actual === null) {
          gaps.push(gap(
            "SOURCE_DIGEST_UNREADABLE",
            "源 " + record.source_id + " 无法读取摘要。",
            "确认文件可读后重跑。",
          ));
        } else if (actual !== record.sha256) {
          gaps.push(gap(
            "SOURCE_DIGEST_MISMATCH",
            "源 " + record.source_id + " 的实际摘要与索引不一致，索引与授权同时失效。",
            "重新建立索引并重新取得授权后重跑；不得沿用旧授权。",
          ));
        } else {
          digestVerified = true;
        }
      }
      if (!digestVerified) {
        sources.push({
          relative_path: entry.relative_path,
          bytes: entry.bytes,
          source_id: record.source_id,
          sha256: record.sha256,
          digest_verified: false,
          rights_state: record.rights.state,
          authorization: "NONE",
          usable: false,
          reason: "摘要未核对通过。",
        });
        continue;
      }
      const verdict = resolveSourceAuthorization(record, grants);
      if (!verdict.ok) {
        sources.push({
          relative_path: entry.relative_path,
          bytes: entry.bytes,
          source_id: record.source_id,
          sha256: record.sha256,
          digest_verified: true,
          rights_state: record.rights.state,
          authorization: "NONE",
          usable: false,
          reason: verdict.code + "：" + verdict.detail,
        });
        continue;
      }
      if (isNonRealMaterial(record)) {
        const grant = grants.find((item) => item.source_id === record.source_id);
        if (verdict.basis !== "EXTERNAL_GRANT" || grant?.allows_non_real_material !== true) {
          sources.push({
            relative_path: entry.relative_path,
            bytes: entry.bytes,
            source_id: record.source_id,
            sha256: record.sha256,
            digest_verified: true,
            rights_state: record.rights.state,
            authorization: verdict.basis,
            usable: false,
            reason: "来源标注为 FIXTURE 的非真实素材，未获显式授权。",
          });
          continue;
        }
      }
      sources.push({
        relative_path: entry.relative_path,
        bytes: entry.bytes,
        source_id: record.source_id,
        sha256: record.sha256,
        digest_verified: true,
        rights_state: record.rights.state,
        authorization: verdict.basis,
        usable: true,
        reason: null,
      });
    }
  }
  const usableSources = sources.filter((item) => item.usable);
  const mediaCount = sources.length;
  if (mediaCount === 0) {
    gaps.push(gap(
      "NO_MEDIA_SOURCE",
      "授权范围内没有可用的媒体文件。",
      "提供已登记且有授权的原料后重跑。",
    ));
  } else if (usableSources.length === 0) {
    gaps.push(gap(
      "RIGHTS_UNKNOWN_NOT_AUTHORIZED",
      "全部 " + mediaCount + " 个媒体文件都没有可用授权，fail closed。",
      "补齐权利登记或绑定源摘要的授权记录后重跑；UNKNOWN 不得当作已授权。",
    ));
  } else if (usableSources.length < mediaCount) {
    gaps.push(gap(
      "SOURCES_ISOLATED",
      (mediaCount - usableSources.length) + " 个媒体文件被隔离，只使用其余已授权素材。",
      "如需使用被隔离素材，补齐其授权后重跑；隔离项不得静默进入候选。",
    ));
  }
  checks.push({
    id: "rights",
    status: mediaCount === 0 || usableSources.length === 0 ? "fail" : usableSources.length < mediaCount ? "degraded" : "pass",
    detail: "媒体 " + mediaCount + " 个，可用 " + usableSources.length + " 个",
  });

  // 5) 工具可用性
  const missingTools: string[] = [];
  for (const id of ["local_binary:python3", "local_binary:ffprobe"]) {
    const capability = findCapability(options.report, id);
    if (capability === null || capability.availability !== "available") {
      missingTools.push(id);
    }
  }
  if (missingTools.length > 0) {
    gaps.push(gap(
      "TOOL_UNAVAILABLE",
      "缺少本地工具：" + missingTools.join(", ") + "。",
      "只能降级为离线候选建议与缺口清单；不得外发、下载或用未批准工具替代。",
    ));
  }
  checks.push({
    id: "tools",
    status: missingTools.length > 0 ? "degraded" : "pass",
    detail: missingTools.length > 0 ? "缺工具，降级为离线候选：" + missingTools.join(", ") : "本地只读工具齐备",
  });

  // 6) 写入范围
  const writeProblems: string[] = [];
  const resolvedWriteRoots: string[] = [];
  for (const root of request.write_roots) {
    if (!isAbsolute(root)) {
      writeProblems.push("写入根必须是绝对路径：" + root);
      continue;
    }
    const absolute = resolve(root);
    const ancestors = await verifyWriteRootAncestors(absolute);
    if (!ancestors.ok) writeProblems.push("写入根路径不可确认：" + ancestors.reason);
    resolvedWriteRoots.push(absolute);
    const allowed = request.allowed_roots.map((item) => resolve(item));
    if (!allowed.some((item) => isInside(item, absolute))) {
      writeProblems.push("写入根越界：" + absolute);
    }
    if (sourceRoot !== null && isInside(sourceRoot, absolute)) {
      writeProblems.push("写入根落在原料目录内，会覆盖原片：" + absolute);
    }
    for (const prefix of FORBIDDEN_WRITE_PREFIXES) {
      const forbidden = resolve(repoRoot, prefix);
      if (isInside(forbidden, absolute)) {
        writeProblems.push("写入根落在受保护路径 " + prefix + " 内：" + absolute);
      }
    }
  }
  if (resolvedWriteRoots.length === 0) writeProblems.push("至少需要一个写入根");
  for (const problem of writeProblems) {
    gaps.push(gap("WRITE_SCOPE_INVALID", problem, "改为授权范围内、且不在原料目录与受保护路径内的目录后重跑。"));
  }
  checks.push({
    id: "write_scope",
    status: writeProblems.length > 0 ? "fail" : "pass",
    detail: writeProblems.length > 0 ? writeProblems.join("；") : "写入根 " + resolvedWriteRoots.join(", "),
  });

  // 7) 正式写入与建作业（本包一律拒绝）
  const formalRequested = request.formal_write_requested === true || request.create_job_requested === true;
  if (formalRequested) {
    gaps.push(gap(
      "FORMAL_WRITE_BLOCKED",
      "本包不创建正式作业、不写正式工程：正式写入与冷重开受 B-NL018 阻塞。",
      "放行需同时满足三项独立必要条件：创作者在 Windows UI 完成 trusted_ui 业务确认、contracts 与 PreparedDraftVerifier 能力获授权修订、写入目录权限已核可；三者缺一不可，单一确认不解锁。实施席不得代答。",
    ));
  }
  checks.push({
    id: "formal_write",
    status: formalRequested ? "fail" : "pass",
    detail: formalRequested ? "请求了正式写入或建作业，被拒绝" : "未请求正式写入或建作业",
  });

  // 8) 重复请求
  const fingerprint = requestFingerprint({
    source_dir: sourceRoot ?? request.source_dir,
    goal: request.goal,
    task_type: taskType,
    write_roots: resolvedWriteRoots.length > 0 ? resolvedWriteRoots : request.write_roots,
    index_sha256: indexSha,
    authorizations: grants,
  });
  const prior = (request.prior_requests ?? []).find((item) => item.fingerprint === fingerprint) ?? null;
  checks.push({
    id: "duplicate",
    status: prior === null ? "pass" : "degraded",
    detail: prior === null
      ? "未发现同指纹的既有请求"
      : "命中既有请求（project " + prior.project_id + "，job " + String(prior.job_id) + "），只允许恢复，不得重复创建",
  });
  if (prior !== null) {
    gaps.push(gap(
      "DUPLICATE_REQUEST",
      "同一请求已存在既有作业：project " + prior.project_id + "，run " + String(prior.run_id) + "，job " + String(prior.job_id) + "。",
      "先读回项目、修订与作业并核对一致，再恢复同一运行；禁止重复创建作业。",
    ));
  }

  const hasFail = checks.some((check) => check.status === "fail");
  const hasDegraded = checks.some((check) => check.status === "degraded");
  const decision: PreflightResult["decision"] = hasFail
    ? "refuse"
    : prior !== null
      ? "resume"
      : hasDegraded
        ? "degraded"
        : "proceed";

  const pipelines = taskType === null ? [] : [...TASK_TYPE_PIPELINES[taskType]];
  const capabilitiesUsed: string[] = [];
  for (const name of pipelines) {
    const capability = findCapability(options.report, "upstream_pipeline:" + name);
    if (capability !== null && capability.availability === "available") capabilitiesUsed.push(capability.id);
  }

  return {
    schema: AUTO_EDIT_PREFLIGHT_SCHEMA,
    request_fingerprint: fingerprint,
    decision,
    task_type: taskType,
    task_type_source: taskTypeSource,
    pipelines,
    checks,
    gaps,
    sources,
    usable_source_count: usableSources.length,
    capabilities_used: capabilitiesUsed,
    next_actions: planNextActions(),
    resume_of: prior,
    creates_job: false,
    writes_formal_project: false,
    side_effects: "none",
  };
}

/** 目录内容摘要，用于证明预检没有产生副作用。 */
export async function directoryDigest(root: string): Promise<string> {
  const scan = await scanSourceDirectory(root, { maxEntries: 100_000 });
  const hash = createHash("sha256");
  for (const entry of scan.entries) {
    hash.update(entry.relative_path + "\u0000" + entry.kind + "\u0000" + String(entry.bytes) + "\u0000");
    if (entry.kind === "media" || entry.kind === "other") {
      const digest = await sha256OfFile(resolve(root, entry.relative_path)).catch(() => "UNREADABLE");
      hash.update(digest);
    }
    hash.update("\u0000");
  }
  return hash.digest("hex");
}

/** WSL 路径 → Windows 路径，供交接包使用；非 /mnt/c 挂载返回 null。 */
export function toWindowsPath(absoluteUnixPath: string, mountPrefix = "/mnt/c"): string | null {
  if (!absoluteUnixPath.startsWith(mountPrefix + "/")) return null;
  return "C:" + absoluteUnixPath.slice(mountPrefix.length).replace(/\//gu, "\\");
}
