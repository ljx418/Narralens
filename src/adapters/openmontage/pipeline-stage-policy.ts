/**
 * C03 · 任务类型 → 上游管线 → 每个 stage 的复用/替代/跳过策略，以及本包批准的工具与参数。
 *
 * 依据 docs/design/narralens-creative-system/OPENMONTAGE.md：
 *   - idea/research/proposal/script 绑定本地证据与现有提案；
 *   - scene_plan/assets/edit 产出候选；compose 映射 C06；publish 禁止；
 *   - 未知步骤停该路径；只传批准的参数与本地文件。
 */

import type { SupportedPipeline } from "./upstream-readonly-reader.js";

export const TASK_TYPES = [
  "long_talk_clip_split",
  "interview_talk",
  "travel_food",
  "beat_style_reference",
  "narration_over_footage",
] as const;

export type TaskType = (typeof TASK_TYPES)[number];

export const TASK_TYPE_LABELS: Readonly<Record<TaskType, string>> = {
  long_talk_clip_split: "长口播拆条",
  interview_talk: "访谈口播",
  travel_food: "旅行美食",
  beat_style_reference: "卡点风格参考",
  narration_over_footage: "旁白混合实拍",
};

export const TASK_TYPE_NOTES: Readonly<Record<TaskType, string>> = {
  long_talk_clip_split: "取段、开头与独立性审查；原意不完整时扩回原句，不做静默裁切。",
  interview_talk: "说话轮次、分镜与补画面；不确定讲者时保留连续原声。",
  travel_food: "先读素材再定场景与顺序；不足列缺镜，不虚构。",
  beat_style_reference: "只借节奏、色彩与声音设计；无音乐权利时沿用现场声。",
  narration_over_footage: "补述与实拍交替；无服务时保留同期声。",
};

export const TASK_TYPE_PIPELINES: Readonly<Record<TaskType, readonly SupportedPipeline[]>> = {
  long_talk_clip_split: ["clip-factory"],
  interview_talk: ["podcast-repurpose", "talking-head"],
  travel_food: ["documentary-montage"],
  beat_style_reference: ["cinematic"],
  narration_over_footage: ["hybrid"],
};

export type StageDisposition = "reuse" | "replace" | "skip" | "halted";

export const DISPOSITION_LABELS: Readonly<Record<StageDisposition, string>> = {
  reuse: "复用",
  replace: "替代",
  skip: "跳过",
  halted: "停该路径",
};

export interface StagePolicyEntry {
  readonly disposition: StageDisposition;
  readonly reason: string;
  readonly local_replacement: string | null;
  readonly local_dependencies: readonly string[];
}

/** 已登记的 stage 策略。未登记的步骤一律停该路径，不做猜测。 */
export const KNOWN_STAGE_POLICIES: Readonly<Record<string, StagePolicyEntry>> = {
  idea: {
    disposition: "replace",
    reason: "上游 idea-director 依赖上游 brief 产物与 checkpoint 写入；本包只读上游，意图改由 C01 skills/narralens 与现有提案请求绑定本地证据。",
    local_replacement: "C01 skills/narralens 意图与现有提案请求",
    local_dependencies: [],
  },
  research: {
    disposition: "skip",
    reason: "上游 research 仅提供 web_search，属外联检索；本包禁止网络访问与下载，改用本地素材与既有证据。",
    local_replacement: null,
    local_dependencies: [],
  },
  proposal: {
    disposition: "replace",
    reason: "复用现有 ProposalAdapter / ProposalComparisonAdapter 的提案比较服务；上游 proposal 阶段需写 checkpoint，本包不写。",
    local_replacement: "src/adapters/openmontage/proposal-adapter.ts、proposal-comparison-adapter.ts",
    local_dependencies: ["本地意图与证据"],
  },
  script: {
    disposition: "replace",
    reason: "上游 script 依赖 transcriber；本包未评估转写能力，脚本与文案改由本地链承担，不静默替代。",
    local_replacement: "本地转写与文案链（NL-016 起）",
    local_dependencies: ["本地素材登记"],
  },
  scene_plan: {
    disposition: "reuse",
    reason: "复用上游 tools/analysis 的 scene_detect / frame_sampler 真实时码与帧作为分镜候选依据；分镜产物仍由本地 C02 生成，不写上游 checkpoint。",
    local_replacement: null,
    local_dependencies: ["原片只读样本", "scene_detect / frame_sampler 实测证据"],
  },
  assets: {
    disposition: "replace",
    reason: "上游 assets 含检索、下载、生成与付费工具；本包禁止下载、外发与付费调用，改为登记本地已授权素材，缺镜列空缺。",
    local_replacement: "NL-016 本地素材登记与片段索引（src/host/assets/SegmentIndex）",
    local_dependencies: ["本地已授权素材"],
  },
  edit: {
    disposition: "replace",
    reason: "选段候选由 C02 EditProposal 产出；上游 edit-director 写上游 checkpoint，本包禁止写入。",
    local_replacement: "src/host/creative/EditProposal 候选",
    local_dependencies: ["片段索引", "必留与禁用条件"],
  },
  compose: {
    disposition: "replace",
    reason: "compose 映射到 C06 native-draft-plan.ts / native-draft-assembler.ts；本包不渲染、不重导旧片。",
    local_replacement: "src/host/render/native-draft-plan.ts、native-draft-assembler.ts",
    local_dependencies: ["已选片段与源 PTS"],
  },
  publish: {
    disposition: "skip",
    reason: "publish 阶段一律禁用：禁止外发、发布与付费调用。",
    local_replacement: null,
    local_dependencies: [],
  },
};

/** 已登记的子阶段策略（<stage>.<sub_stage>）。 */
export const KNOWN_SUB_STAGE_POLICIES: Readonly<Record<string, StagePolicyEntry>> = {
  "proposal.sample": {
    disposition: "skip",
    reason: "上游 proposal.sample 需 tts/image/video selector 与合成工具产出样片；本包不生成样片，不调用生成或合成工具。",
    local_replacement: null,
    local_dependencies: [],
  },
};

export const PUBLISH_STEP_PREFIX = "publish";

/** 管线级补充说明：只追加理由，不改变处置。 */
export const PIPELINE_STAGE_NOTES: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  "clip-factory": {
    script: "长口播拆条取段、开头与独立性审查；原意不完整时扩回原句。",
  },
  "podcast-repurpose": {
    script: "说话轮次与分镜；不确定讲者时保留连续原声。",
  },
  "talking-head": {
    scene_plan: "说话轮次与分镜；face_tracker 与 silence_cutter 本包未运行，仅登记能力缺口。",
  },
  "documentary-montage": {
    scene_plan: "先读素材再定场景与顺序；不足列缺镜，不虚构。",
    assets: "上游 direct_clip_search / corpus_builder / clip_search 均为联网检索，本包一律不调用。",
  },
  cinematic: {
    research: "卡点与风格参考只借节奏、色彩与声音设计；无音乐权利时沿用现场声。",
    scene_plan: "参考片只提取节奏与构图，不复制画面。",
  },
  hybrid: {
    script: "补述与实拍交替；无服务时保留同期声。",
  },
};

export type ToolClassification =
  | "approved_local_analysis"
  | "local_not_run_this_package"
  | "blocked_network"
  | "blocked_paid_or_generation"
  | "blocked_compose_or_render"
  | "unclassified";

export interface ToolDecision {
  readonly classification: ToolClassification;
  readonly approved: boolean;
  readonly reason: string;
}

/**
 * 工具分类表。默认拒绝：未登记的工具一律 unclassified 且不批准。
 * 本包只批准四个本地只读分析工具。
 */
export const TOOL_DECISIONS: Readonly<Record<string, ToolDecision>> = {
  scene_detect: { classification: "approved_local_analysis", approved: true, reason: "本地切镜分析，只读原片，产物只写批准目录。" },
  frame_sampler: { classification: "approved_local_analysis", approved: true, reason: "本地采帧，只读原片，帧只写批准目录。" },
  audio_probe: { classification: "approved_local_analysis", approved: true, reason: "ffprobe 只读探测，无副作用。" },
  audio_energy: { classification: "approved_local_analysis", approved: true, reason: "本地响度分析，无副作用。" },
  transcriber: { classification: "local_not_run_this_package", approved: false, reason: "与现有本地转写择可用者；本包未评估，不调用。" },
  silence_cutter: { classification: "local_not_run_this_package", approved: false, reason: "仅评估切点；本包未运行。" },
  video_trimmer: { classification: "local_not_run_this_package", approved: false, reason: "仅在需要时产出可追溯候选衍生段，禁止覆盖原片；本包未运行。" },
  face_tracker: { classification: "local_not_run_this_package", approved: false, reason: "本包未运行，登记为能力缺口。" },
  video_analyzer: { classification: "local_not_run_this_package", approved: false, reason: "参考片分析能力本包未评估，不调用。" },
  video_understand: { classification: "local_not_run_this_package", approved: false, reason: "本包未评估，不调用。" },
  web_search: { classification: "blocked_network", approved: false, reason: "外联检索，本包禁止网络访问。" },
  direct_clip_search: { classification: "blocked_network", approved: false, reason: "联网检索素材，本包禁止下载与外联。" },
  corpus_builder: { classification: "blocked_network", approved: false, reason: "联网构建语料，本包禁止下载与外联。" },
  clip_search: { classification: "blocked_network", approved: false, reason: "联网检索素材，本包禁止下载与外联。" },
  video_downloader: { classification: "blocked_network", approved: false, reason: "下载工具，本包一律禁止。" },
  transcript_fetcher: { classification: "blocked_network", approved: false, reason: "外联抓取，本包禁止网络访问。" },
  pixabay_music: { classification: "blocked_network", approved: false, reason: "外联素材源，本包禁止下载。" },
  freesound_music: { classification: "blocked_network", approved: false, reason: "外联素材源，本包禁止下载。" },
  music_gen: { classification: "blocked_paid_or_generation", approved: false, reason: "生成或付费调用，本包禁止。" },
  image_selector: { classification: "blocked_paid_or_generation", approved: false, reason: "生成或付费调用，本包禁止。" },
  video_selector: { classification: "blocked_paid_or_generation", approved: false, reason: "生成或付费调用，本包禁止。" },
  tts_selector: { classification: "blocked_paid_or_generation", approved: false, reason: "语音合成或付费调用，本包禁止。" },
  diagram_gen: { classification: "blocked_paid_or_generation", approved: false, reason: "生成调用，本包禁止。" },
  code_snippet: { classification: "blocked_paid_or_generation", approved: false, reason: "生成调用，本包禁止。" },
  threejs_world: { classification: "blocked_paid_or_generation", approved: false, reason: "生成调用，本包禁止。" },
  threejs_asset_catalog: { classification: "blocked_paid_or_generation", approved: false, reason: "生成或外联素材，本包禁止。" },
  atlas_3d: { classification: "blocked_paid_or_generation", approved: false, reason: "生成或付费调用，本包禁止。" },
  fal_3d: { classification: "blocked_paid_or_generation", approved: false, reason: "付费外部服务，本包禁止。" },
  blender_world: { classification: "blocked_paid_or_generation", approved: false, reason: "生成调用，本包禁止。" },
  video_compose: { classification: "blocked_compose_or_render", approved: false, reason: "合成渲染属 C06 及以后，本包不渲染、不重导旧片。" },
  video_stitch: { classification: "blocked_compose_or_render", approved: false, reason: "合成渲染，本包不运行。" },
  hyperframes_compose: { classification: "blocked_compose_or_render", approved: false, reason: "合成渲染，本包不运行。" },
  audio_mixer: { classification: "blocked_compose_or_render", approved: false, reason: "混音属装配阶段，本包不运行。" },
  color_grade: { classification: "blocked_compose_or_render", approved: false, reason: "调色属装配阶段，本包不运行。" },
  audio_enhance: { classification: "blocked_compose_or_render", approved: false, reason: "声音增强属装配阶段，本包不运行。" },
  face_enhance: { classification: "blocked_compose_or_render", approved: false, reason: "画面增强属装配阶段，本包不运行。" },
  eye_enhance: { classification: "blocked_compose_or_render", approved: false, reason: "画面增强属装配阶段，本包不运行。" },
  auto_reframe: { classification: "blocked_compose_or_render", approved: false, reason: "重构图属装配阶段，本包不运行。" },
  remotion_caption_burn: { classification: "blocked_compose_or_render", approved: false, reason: "烧录字幕属装配阶段，本包不运行。" },
  showcase_card: { classification: "blocked_compose_or_render", approved: false, reason: "包装属装配阶段，本包不运行。" },
  visual_qa: { classification: "blocked_compose_or_render", approved: false, reason: "成片质检属装配阶段，本包不运行。" },
  subtitle_gen: { classification: "blocked_compose_or_render", approved: false, reason: "字幕生成属装配阶段，本包不产出。" },
};

export const UNCLASSIFIED_TOOL_DECISION: ToolDecision = {
  classification: "unclassified",
  approved: false,
  reason: "未登记分类，默认拒绝；需 MAIN 登记策略后才能使用。",
};

export function decideTool(tool: string): ToolDecision {
  return TOOL_DECISIONS[tool] ?? UNCLASSIFIED_TOOL_DECISION;
}

export const APPROVED_LOCAL_ANALYSIS_TOOLS = [
  "scene_detect",
  "frame_sampler",
  "audio_probe",
  "audio_energy",
] as const;

export interface ApprovedToolContract {
  readonly tool: string;
  readonly approved_params: readonly string[];
  readonly required_params: readonly string[];
  readonly output_params: readonly string[];
  readonly writes_files: boolean;
}

export const APPROVED_TOOL_CONTRACTS: Readonly<Record<string, ApprovedToolContract>> = {
  scene_detect: {
    tool: "scene_detect",
    approved_params: ["input_path", "method", "threshold", "min_scene_length_seconds", "output_path"],
    required_params: ["input_path", "output_path"],
    output_params: ["output_path"],
    writes_files: true,
  },
  frame_sampler: {
    tool: "frame_sampler",
    approved_params: ["input_path", "strategy", "interval_seconds", "count", "timestamps", "scene_boundaries", "max_frames", "output_dir", "format", "quality"],
    required_params: ["input_path", "strategy", "output_dir"],
    output_params: ["output_dir"],
    writes_files: true,
  },
  audio_probe: {
    tool: "audio_probe",
    approved_params: ["input_path"],
    required_params: ["input_path"],
    output_params: [],
    writes_files: false,
  },
  audio_energy: {
    tool: "audio_energy",
    approved_params: ["input_path", "video_duration_seconds", "energy_threshold_lufs"],
    required_params: ["input_path"],
    output_params: [],
    writes_files: false,
  },
};

export type ToolRequestRejection =
  | "TOOL_NOT_APPROVED"
  | "PARAM_NOT_APPROVED"
  | "MISSING_REQUIRED_PARAM"
  | "INPUT_NOT_LOCAL_FILE"
  | "OUTPUT_REQUIRED"
  | "OUTPUT_OUTSIDE_APPROVED_ROOT";

export type ToolRequestVerdict =
  | { readonly ok: true; readonly tool: string; readonly params: Readonly<Record<string, unknown>> }
  | { readonly ok: false; readonly code: ToolRequestRejection; readonly detail: string };

function isLocalAbsolutePath(value: string): boolean {
  if (value.length === 0) return false;
  if (value.includes("://")) return false;
  if (value.includes("\0") || value.includes("\n") || value.includes("\r")) return false;
  if (value.startsWith("-")) return false;
  return value.startsWith("/") || /^[A-Za-z]:[\\/]/.test(value);
}

function isInside(root: string, candidate: string): boolean {
  const normalizedRoot = root.endsWith("/") ? root : root + "/";
  return candidate === root || candidate.startsWith(normalizedRoot);
}

/**
 * 校验一次本地上游工具调用：工具必须在批准名单内，参数必须是批准参数，
 * 输入必须是本地绝对路径，产物必须显式落在批准目录内（原片与 vendor 永不作为输出）。
 */
export function validateApprovedToolRequest(
  tool: string,
  params: Readonly<Record<string, unknown>>,
  approvedOutputRoot: string,
): ToolRequestVerdict {
  const contract = APPROVED_TOOL_CONTRACTS[tool];
  if (!contract) {
    return { ok: false, code: "TOOL_NOT_APPROVED", detail: "工具未列入本包批准名单：" + tool };
  }
  for (const key of Object.keys(params)) {
    if (!contract.approved_params.includes(key)) {
      return { ok: false, code: "PARAM_NOT_APPROVED", detail: "参数未获批准：" + tool + "." + key };
    }
  }
  for (const key of contract.required_params) {
    if (params[key] === undefined || params[key] === null) {
      return { ok: false, code: "MISSING_REQUIRED_PARAM", detail: "缺少必需参数：" + tool + "." + key };
    }
  }
  const inputPath = params["input_path"];
  if (typeof inputPath !== "string" || !isLocalAbsolutePath(inputPath)) {
    return { ok: false, code: "INPUT_NOT_LOCAL_FILE", detail: "input_path 必须是本地绝对文件路径" };
  }
  if (contract.writes_files) {
    for (const key of contract.output_params) {
      const value = params[key];
      if (typeof value !== "string" || value.length === 0) {
        return { ok: false, code: "OUTPUT_REQUIRED", detail: "必须显式提供产物路径：" + tool + "." + key };
      }
      if (!isLocalAbsolutePath(value) || !isInside(approvedOutputRoot, value)) {
        return { ok: false, code: "OUTPUT_OUTSIDE_APPROVED_ROOT", detail: "产物必须落在批准目录内：" + tool + "." + key };
      }
    }
  }
  return { ok: true, tool, params };
}

export interface BridgeGuardrails {
  readonly upstream_read_only: true;
  readonly bytecode_writes: string;
  readonly arbitrary_command_execution: false;
  readonly network_access: false;
  readonly downloads: false;
  readonly external_send: false;
  readonly paid_calls: false;
  readonly upstream_checkpoint_writes: false;
  readonly publish: false;
  readonly inputs: string;
  readonly approved_local_tools: readonly string[];
}

export function describeGuardrails(): BridgeGuardrails {
  return {
    upstream_read_only: true,
    bytecode_writes: "disabled（argv 固定 -B，环境 PYTHONDONTWRITEBYTECODE=1）",
    arbitrary_command_execution: false,
    network_access: false,
    downloads: false,
    external_send: false,
    paid_calls: false,
    upstream_checkpoint_writes: false,
    publish: false,
    inputs: "只传本地文件与批准参数",
    approved_local_tools: [...APPROVED_LOCAL_ANALYSIS_TOOLS],
  };
}
