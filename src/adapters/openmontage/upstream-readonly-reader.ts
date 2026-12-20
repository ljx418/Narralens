import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";

/**
 * C03 · 只读上游读取器。
 *
 * 只做三件事，且每件事的 argv 形状都是固定的：
 *   1. python3 -B -c <固定脚本> <vendorRoot> <管线名...>
 *      —— 通过上游 lib/pipeline_loader.py 的 load_pipeline_readonly 读取 stage 顺序与关联 Skill/工具；
 *   2. git rev-parse HEAD —— 观测上游 SHA，与固定值比对；
 *   3. git status --porcelain —— 确认上游工作树未被本包污染。
 *
 * 约束：
 *   - 禁止 shell（shell:false），禁止任何未登记的命令形状；
 *   - 禁止向 vendor 写 __pycache__（argv 固定带 -B，环境再设 PYTHONDONTWRITEBYTECODE=1）；
 *   - 禁止网络、下载、外发、付费调用与上游 checkpoint 写入：本读取器不传任何项目目录，
 *     上游 loader 只做 YAML 读取与 schema 校验；
 *   - 管线名只作为 argv 数据传递，不拼接进代码。
 */

export const PINNED_UPSTREAM_SHA = "9327439db69021ab4b0e2776729bf3b58fdb5a87";
export const UPSTREAM_READ_SCHEMA = "narralens.openmontage.upstream_read@1";

export const SUPPORTED_PIPELINES = [
  "clip-factory",
  "podcast-repurpose",
  "documentary-montage",
  "cinematic",
  "hybrid",
  "talking-head",
] as const;

export type SupportedPipeline = (typeof SUPPORTED_PIPELINES)[number];

const PIPELINE_NAME_PATTERN = /^[a-z0-9][a-z0-9-]*$/;

/** 固定读取脚本：只调用上游只读入口，输出稳定 JSON。管线名来自 argv，不进入代码。 */
export const UPSTREAM_READ_SCRIPT = [
  "import json, sys",
  "",
  "vendor_root = sys.argv[1]",
  "names = sys.argv[2:]",
  "ALLOWED = set('abcdefghijklmnopqrstuvwxyz0123456789-')",
  "for name in names:",
  "    if not name or any(ch not in ALLOWED for ch in name):",
  "        raise SystemExit('UNAPPROVED_PIPELINE_NAME')",
  "",
  "sys.path.insert(0, vendor_root)",
  "",
  "from lib.pipeline_loader import (",
  "    get_permitted_extensions,",
  "    get_reference_input_config,",
  "    get_required_tools,",
  "    get_stage_human_approval_default,",
  "    get_stage_order,",
  "    get_stage_skill,",
  "    get_stage_sub_stages,",
  "    load_pipeline_readonly,",
  ")",
  "",
  "def as_text_list(values):",
  "    return [str(value) for value in (values or [])]",
  "",
  "def as_optional_bool(value):",
  "    return None if value is None else bool(value)",
  "",
  "pipelines = []",
  "for name in names:",
  "    manifest = load_pipeline_readonly(name)",
  "    stages = []",
  "    for stage in manifest['stages']:",
  "        stage_name = str(stage['name'])",
  "        sub_stages = []",
  "        for sub in get_stage_sub_stages(manifest, stage_name):",
  "            sub_stages.append({",
  "                'name': str(sub.get('name', '')),",
  "                'condition': sub.get('condition'),",
  "                'tools_available': as_text_list(sub.get('tools_available')),",
  "                'human_approval_default': as_optional_bool(sub.get('human_approval_default')),",
  "            })",
  "        stages.append({",
  "            'name': stage_name,",
  "            'skill': get_stage_skill(manifest, stage_name),",
  "            'produces': as_text_list(stage.get('produces')),",
  "            'required_artifacts_in': as_text_list(stage.get('required_artifacts_in')),",
  "            'optional_artifacts_in': as_text_list(stage.get('optional_artifacts_in')),",
  "            'required_tools': as_text_list(stage.get('required_tools')),",
  "            'optional_tools': as_text_list(stage.get('optional_tools')),",
  "            'tools_available': as_text_list(stage.get('tools_available')),",
  "            'preferred_tools': as_text_list(stage.get('preferred_tools')),",
  "            'fallback_tools': as_text_list(stage.get('fallback_tools')),",
  "            'checkpoint_required': bool(stage.get('checkpoint_required', False)),",
  "            'human_approval_default': get_stage_human_approval_default(manifest, stage_name),",
  "            'sub_stages': sub_stages,",
  "        })",
  "    reference = get_reference_input_config(manifest)",
  "    pipelines.append({",
  "        'name': str(manifest.get('name', name)),",
  "        'version': str(manifest.get('version', '')),",
  "        'category': manifest.get('category'),",
  "        'stability': manifest.get('stability'),",
  "        'stage_order': [str(item) for item in get_stage_order(manifest)],",
  "        'stages': stages,",
  "        'required_tools': sorted(get_required_tools(manifest)),",
  "        'extensions': {key: bool(value) for key, value in sorted(get_permitted_extensions(manifest).items())},",
  "        'reference_input': {",
  "            'supported': bool(reference.get('supported', False)),",
  "            'analysis_tools': as_text_list(reference.get('analysis_tools')),",
  "        },",
  "    })",
  "",
  "print(json.dumps({",
  "    'schema': 'narralens.openmontage.upstream_read@1',",
  "    'loader': {",
  "        'module': 'lib/pipeline_loader.py',",
  "        'entry': 'load_pipeline_readonly',",
  "        'bytecode_writes': 'disabled',",
  "    },",
  "    'pipelines': pipelines,",
  "}, ensure_ascii=False, sort_keys=True))",
].join("\n");

export interface UpstreamSubStage {
  readonly name: string;
  readonly condition: string | null;
  readonly tools_available: readonly string[];
  readonly human_approval_default: boolean | null;
}

export interface UpstreamStage {
  readonly name: string;
  readonly skill: string | null;
  readonly produces: readonly string[];
  readonly required_artifacts_in: readonly string[];
  readonly optional_artifacts_in: readonly string[];
  readonly required_tools: readonly string[];
  readonly optional_tools: readonly string[];
  readonly tools_available: readonly string[];
  readonly preferred_tools: readonly string[];
  readonly fallback_tools: readonly string[];
  readonly checkpoint_required: boolean;
  readonly human_approval_default: boolean | null;
  readonly sub_stages: readonly UpstreamSubStage[];
}

export interface UpstreamPipelineManifest {
  readonly name: string;
  readonly version: string;
  readonly category: string | null;
  readonly stability: string | null;
  readonly stage_order: readonly string[];
  readonly stages: readonly UpstreamStage[];
  readonly required_tools: readonly string[];
  readonly extensions: Readonly<Record<string, boolean>>;
  readonly reference_input: { readonly supported: boolean; readonly analysis_tools: readonly string[] };
}

export interface UpstreamReadResult {
  readonly schema: typeof UPSTREAM_READ_SCHEMA;
  readonly vendor_dir: string;
  readonly head_sha: string;
  readonly tree_dirty: boolean;
  readonly dirty_entries: readonly string[];
  readonly loader: { readonly module: string; readonly entry: string; readonly bytecode_writes: string };
  readonly digests: {
    readonly loader_sha256: string;
    readonly pipeline_defs: Readonly<Record<string, string>>;
  };
  readonly pipelines: readonly UpstreamPipelineManifest[];
}

export type UpstreamCommandKind = "pipeline-read" | "head-sha" | "tree-status";

export interface UpstreamCommandRequest {
  readonly kind: UpstreamCommandKind;
  readonly executable: string;
  readonly args: readonly string[];
  readonly cwd: string;
  readonly timeoutMs: number;
}

export interface UpstreamCommandResult {
  readonly exitCode: number;
  readonly stdout: string;
  readonly stderr: string;
}

export type UpstreamCommandRunner = (request: UpstreamCommandRequest) => Promise<UpstreamCommandResult>;

export interface UpstreamReaderOptions {
  readonly vendorDir: string;
  readonly pythonExecutable?: string;
  readonly timeoutMs?: number;
  readonly maxOutputBytes?: number;
  readonly runCommand?: UpstreamCommandRunner;
}

export class UpstreamReadError extends Error {
  constructor(readonly code: string, message: string) {
    super(message);
    this.name = "UpstreamReadError";
  }
}

/**
 * 命令白名单：只允许三种固定形状。任何其他形状（shell、下载、外发、任意脚本）在
 * 进入 runner 之前就被拒绝，因此调用方无法借参数注入命令。
 */
export function assertApprovedCommand(request: UpstreamCommandRequest, vendorDir: string, pythonExecutable: string): void {
  if (request.cwd !== vendorDir) {
    throw new UpstreamReadError("UNAPPROVED_COMMAND", "上游命令只能在固定的 vendor 目录执行");
  }
  const args = request.args;
  if (request.kind === "pipeline-read") {
    if (request.executable !== pythonExecutable) {
      throw new UpstreamReadError("UNAPPROVED_COMMAND", "管线读取只能使用已登记的 python 可执行文件");
    }
    if (args[0] !== "-B" || args[1] !== "-c" || args[2] !== UPSTREAM_READ_SCRIPT || args[3] !== vendorDir) {
      throw new UpstreamReadError("UNAPPROVED_COMMAND", "管线读取必须使用固定脚本、固定 vendor 根且禁止写入字节码");
    }
    const names = args.slice(4);
    if (names.length === 0 || !names.every((name) => PIPELINE_NAME_PATTERN.test(name))) {
      throw new UpstreamReadError("UNAPPROVED_COMMAND", "管线名只接受小写字母、数字与连字符");
    }
    return;
  }
  if (request.executable !== "git") {
    throw new UpstreamReadError("UNAPPROVED_COMMAND", "上游版本观测只能使用 git");
  }
  if (request.kind === "head-sha" && args.length === 2 && args[0] === "rev-parse" && args[1] === "HEAD") return;
  if (request.kind === "tree-status" && args.length === 2 && args[0] === "status" && args[1] === "--porcelain") return;
  throw new UpstreamReadError("UNAPPROVED_COMMAND", "未登记的 git 命令形状");
}

function createDefaultRunner(vendorDir: string, pythonExecutable: string, maxOutputBytes: number): UpstreamCommandRunner {
  return async (request: UpstreamCommandRequest): Promise<UpstreamCommandResult> => {
    assertApprovedCommand(request, vendorDir, pythonExecutable);
    return await new Promise<UpstreamCommandResult>((resolvePromise, reject) => {
      const child = spawn(request.executable, [...request.args], {
        shell: false,
        windowsHide: true,
        cwd: request.cwd,
        stdio: ["ignore", "pipe", "pipe"],
        env: {
          PATH: process.env.PATH ?? "",
          ...(process.env.HOME ? { HOME: process.env.HOME } : {}),
          LANG: "C.UTF-8",
          PYTHONDONTWRITEBYTECODE: "1",
          PYTHONIOENCODING: "utf-8",
          PYTHONUNBUFFERED: "1",
          GIT_TERMINAL_PROMPT: "0",
        },
      });
      const stdout: Buffer[] = [];
      const stderr: Buffer[] = [];
      let stdoutBytes = 0;
      let stderrBytes = 0;
      let settled = false;
      const finish = (error: UpstreamReadError | null, value?: UpstreamCommandResult): void => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        if (error) reject(error);
        else if (value) resolvePromise(value);
      };
      const timer = setTimeout(() => {
        child.kill("SIGTERM");
        finish(new UpstreamReadError("UPSTREAM_TIMEOUT", "上游只读命令超时"));
      }, request.timeoutMs);
      child.stdout.on("data", (chunk: Buffer) => {
        stdoutBytes += chunk.length;
        if (stdoutBytes > maxOutputBytes) {
          child.kill("SIGTERM");
          finish(new UpstreamReadError("UPSTREAM_OUTPUT_TOO_LARGE", "上游只读命令输出超出上限"));
          return;
        }
        stdout.push(chunk);
      });
      child.stderr.on("data", (chunk: Buffer) => {
        if (stderrBytes < 65_536) {
          stderrBytes += chunk.length;
          stderr.push(chunk);
        }
      });
      child.on("error", () => finish(new UpstreamReadError("UPSTREAM_COMMAND_UNAVAILABLE", "上游只读命令无法启动")));
      child.on("close", (code: number | null) => {
        finish(null, {
          exitCode: code ?? -1,
          stdout: Buffer.concat(stdout).toString("utf8"),
          stderr: Buffer.concat(stderr).toString("utf8"),
        });
      });
    });
  };
}

function asRecord(value: unknown, label: string): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new UpstreamReadError("UPSTREAM_PAYLOAD_INVALID", "上游输出缺少对象字段：" + label);
  }
  return value as Record<string, unknown>;
}

function asStringArray(value: unknown, label: string): string[] {
  if (!Array.isArray(value) || !value.every((item) => typeof item === "string")) {
    throw new UpstreamReadError("UPSTREAM_PAYLOAD_INVALID", "上游输出字段不是字符串数组：" + label);
  }
  return value as string[];
}

function asNullableString(value: unknown, label: string): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value !== "string") {
    throw new UpstreamReadError("UPSTREAM_PAYLOAD_INVALID", "上游输出字段不是字符串：" + label);
  }
  return value;
}

function asNullableBoolean(value: unknown, label: string): boolean | null {
  if (value === null || value === undefined) return null;
  if (typeof value !== "boolean") {
    throw new UpstreamReadError("UPSTREAM_PAYLOAD_INVALID", "上游输出字段不是布尔值：" + label);
  }
  return value;
}

function asBoolean(value: unknown, label: string): boolean {
  const parsed = asNullableBoolean(value, label);
  if (parsed === null) {
    throw new UpstreamReadError("UPSTREAM_PAYLOAD_INVALID", "上游输出缺少布尔字段：" + label);
  }
  return parsed;
}

function parseSubStage(value: unknown, label: string): UpstreamSubStage {
  const record = asRecord(value, label);
  return {
    name: asNullableString(record["name"], label + ".name") ?? "",
    condition: asNullableString(record["condition"], label + ".condition"),
    tools_available: asStringArray(record["tools_available"], label + ".tools_available"),
    human_approval_default: asNullableBoolean(record["human_approval_default"], label + ".human_approval_default"),
  };
}

function parseStage(value: unknown, label: string): UpstreamStage {
  const record = asRecord(value, label);
  const subStages = record["sub_stages"];
  if (!Array.isArray(subStages)) {
    throw new UpstreamReadError("UPSTREAM_PAYLOAD_INVALID", "上游输出缺少子阶段数组：" + label);
  }
  return {
    name: asNullableString(record["name"], label + ".name") ?? "",
    skill: asNullableString(record["skill"], label + ".skill"),
    produces: asStringArray(record["produces"], label + ".produces"),
    required_artifacts_in: asStringArray(record["required_artifacts_in"], label + ".required_artifacts_in"),
    optional_artifacts_in: asStringArray(record["optional_artifacts_in"], label + ".optional_artifacts_in"),
    required_tools: asStringArray(record["required_tools"], label + ".required_tools"),
    optional_tools: asStringArray(record["optional_tools"], label + ".optional_tools"),
    tools_available: asStringArray(record["tools_available"], label + ".tools_available"),
    preferred_tools: asStringArray(record["preferred_tools"], label + ".preferred_tools"),
    fallback_tools: asStringArray(record["fallback_tools"], label + ".fallback_tools"),
    checkpoint_required: asBoolean(record["checkpoint_required"], label + ".checkpoint_required"),
    human_approval_default: asNullableBoolean(record["human_approval_default"], label + ".human_approval_default"),
    sub_stages: subStages.map((item, index) => parseSubStage(item, label + ".sub_stages[" + index + "]")),
  };
}

function parsePipeline(value: unknown, label: string): UpstreamPipelineManifest {
  const record = asRecord(value, label);
  const stages = record["stages"];
  if (!Array.isArray(stages)) {
    throw new UpstreamReadError("UPSTREAM_PAYLOAD_INVALID", "上游输出缺少阶段数组：" + label);
  }
  const extensions = asRecord(record["extensions"], label + ".extensions");
  const reference = asRecord(record["reference_input"], label + ".reference_input");
  const parsedExtensions: Record<string, boolean> = {};
  for (const [key, item] of Object.entries(extensions)) {
    parsedExtensions[key] = asBoolean(item, label + ".extensions." + key);
  }
  return {
    name: asNullableString(record["name"], label + ".name") ?? "",
    version: asNullableString(record["version"], label + ".version") ?? "",
    category: asNullableString(record["category"], label + ".category"),
    stability: asNullableString(record["stability"], label + ".stability"),
    stage_order: asStringArray(record["stage_order"], label + ".stage_order"),
    stages: stages.map((item, index) => parseStage(item, label + ".stages[" + index + "]")),
    required_tools: asStringArray(record["required_tools"], label + ".required_tools"),
    extensions: parsedExtensions,
    reference_input: {
      supported: asBoolean(reference["supported"], label + ".reference_input.supported"),
      analysis_tools: asStringArray(reference["analysis_tools"], label + ".reference_input.analysis_tools"),
    },
  };
}

export function parseUpstreamPayload(stdout: string): { loader: UpstreamReadResult["loader"]; pipelines: UpstreamPipelineManifest[] } {
  let raw: unknown;
  try {
    raw = JSON.parse(stdout.trim());
  } catch {
    throw new UpstreamReadError("UPSTREAM_PAYLOAD_INVALID", "上游只读输出不是合法 JSON");
  }
  const record = asRecord(raw, "payload");
  if (record["schema"] !== UPSTREAM_READ_SCHEMA) {
    throw new UpstreamReadError("UPSTREAM_PAYLOAD_INVALID", "上游只读输出 schema 不匹配");
  }
  const loader = asRecord(record["loader"], "payload.loader");
  const pipelines = record["pipelines"];
  if (!Array.isArray(pipelines)) {
    throw new UpstreamReadError("UPSTREAM_PAYLOAD_INVALID", "上游只读输出缺少管线数组");
  }
  return {
    loader: {
      module: asNullableString(loader["module"], "payload.loader.module") ?? "",
      entry: asNullableString(loader["entry"], "payload.loader.entry") ?? "",
      bytecode_writes: asNullableString(loader["bytecode_writes"], "payload.loader.bytecode_writes") ?? "",
    },
    pipelines: pipelines.map((item, index) => parsePipeline(item, "payload.pipelines[" + index + "]")),
  };
}

async function sha256OfFile(path: string): Promise<string> {
  return createHash("sha256").update(await readFile(path)).digest("hex");
}

/**
 * 只读读取上游六条管线。不缓存、不写盘、不触网；每次调用都重新观测 SHA 与工作树，
 * 因此不存在沿用旧结果的隐式路径。
 */
export async function readUpstreamPipelines(options: UpstreamReaderOptions): Promise<UpstreamReadResult> {
  const vendorDir = resolve(options.vendorDir);
  const pythonExecutable = options.pythonExecutable ?? "python3";
  const timeoutMs = options.timeoutMs ?? 30_000;
  const maxOutputBytes = options.maxOutputBytes ?? 4 * 1024 * 1024;
  const runner = options.runCommand ?? createDefaultRunner(vendorDir, pythonExecutable, maxOutputBytes);
  const names = [...SUPPORTED_PIPELINES];

  const readRequest: UpstreamCommandRequest = {
    kind: "pipeline-read",
    executable: pythonExecutable,
    args: ["-B", "-c", UPSTREAM_READ_SCRIPT, vendorDir, ...names],
    cwd: vendorDir,
    timeoutMs,
  };
  assertApprovedCommand(readRequest, vendorDir, pythonExecutable);
  const readResult = await runner(readRequest);
  if (readResult.exitCode !== 0) {
    throw new UpstreamReadError(
      "UPSTREAM_READ_FAILED",
      "上游管线读取失败（exit=" + readResult.exitCode + "）：" + readResult.stderr.trim().slice(0, 400),
    );
  }
  const payload = parseUpstreamPayload(readResult.stdout);
  if (payload.pipelines.length !== names.length) {
    throw new UpstreamReadError("UPSTREAM_PAYLOAD_INVALID", "上游返回的管线数量与请求不一致");
  }

  const headRequest: UpstreamCommandRequest = { kind: "head-sha", executable: "git", args: ["rev-parse", "HEAD"], cwd: vendorDir, timeoutMs };
  assertApprovedCommand(headRequest, vendorDir, pythonExecutable);
  const headResult = await runner(headRequest);
  if (headResult.exitCode !== 0) {
    throw new UpstreamReadError("UPSTREAM_SHA_UNAVAILABLE", "无法读取上游 SHA（exit=" + headResult.exitCode + "）");
  }
  const headSha = headResult.stdout.trim();
  if (!/^[0-9a-f]{40}$/.test(headSha)) {
    throw new UpstreamReadError("UPSTREAM_SHA_UNAVAILABLE", "上游 SHA 格式非法");
  }

  const statusRequest: UpstreamCommandRequest = { kind: "tree-status", executable: "git", args: ["status", "--porcelain"], cwd: vendorDir, timeoutMs };
  assertApprovedCommand(statusRequest, vendorDir, pythonExecutable);
  const statusResult = await runner(statusRequest);
  if (statusResult.exitCode !== 0) {
    throw new UpstreamReadError("UPSTREAM_STATUS_UNAVAILABLE", "无法读取上游工作树状态（exit=" + statusResult.exitCode + "）");
  }
  const dirtyEntries = statusResult.stdout.split("\n").map((line) => line.trim()).filter((line) => line.length > 0);

  const pipelineDefs: Record<string, string> = {};
  for (const name of names) {
    pipelineDefs[name] = await sha256OfFile(resolve(vendorDir, "pipeline_defs", name + ".yaml"));
  }

  return {
    schema: UPSTREAM_READ_SCHEMA,
    vendor_dir: vendorDir,
    head_sha: headSha,
    tree_dirty: dirtyEntries.length > 0,
    dirty_entries: dirtyEntries,
    loader: payload.loader,
    digests: {
      loader_sha256: await sha256OfFile(resolve(vendorDir, "lib", "pipeline_loader.py")),
      pipeline_defs: pipelineDefs,
    },
    pipelines: payload.pipelines,
  };
}
