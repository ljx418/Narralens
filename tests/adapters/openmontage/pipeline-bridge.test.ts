import { readdir, stat } from "node:fs/promises";
import { join, resolve } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import {
  PipelineBridge,
  buildPipelineMapping,
  buildTaskRoute,
  decideReuse,
  type TaskRoute,
  type UpstreamReadOutcome,
} from "../../../src/adapters/openmontage/pipeline-bridge.js";
import {
  APPROVED_LOCAL_ANALYSIS_TOOLS,
  TASK_TYPE_PIPELINES,
  TASK_TYPES,
  validateApprovedToolRequest,
  type TaskType,
} from "../../../src/adapters/openmontage/pipeline-stage-policy.js";
import {
  PINNED_UPSTREAM_SHA,
  SUPPORTED_PIPELINES,
  UPSTREAM_READ_SCRIPT,
  assertApprovedCommand,
  type UpstreamCommandRequest,
  type UpstreamCommandRunner,
} from "../../../src/adapters/openmontage/upstream-readonly-reader.js";

const REPO_ROOT = resolve(import.meta.dirname, "..", "..", "..");
const VENDOR_DIR = resolve(REPO_ROOT, "vendor", "OpenMontage");

const EXPECTED_STAGE_ORDER: Readonly<Record<string, readonly string[]>> = {
  "clip-factory": ["idea", "script", "scene_plan", "assets", "edit", "compose", "publish"],
  "podcast-repurpose": ["idea", "script", "scene_plan", "assets", "edit", "compose", "publish"],
  "documentary-montage": ["idea", "scene_plan", "assets", "edit", "compose"],
  cinematic: ["research", "proposal", "script", "scene_plan", "assets", "edit", "compose", "publish"],
  hybrid: ["idea", "script", "scene_plan", "assets", "edit", "compose", "publish"],
  "talking-head": ["idea", "script", "scene_plan", "assets", "edit", "compose", "publish"],
};

interface DirentLike {
  readonly name: string;
  isFile(): boolean;
  readonly parentPath?: string;
  readonly path?: string;
}

async function listBytecodeFiles(): Promise<Map<string, number>> {
  const found = new Map<string, number>();
  for (const dir of ["lib", "tools", "pipeline_defs", "schemas"]) {
    const entries = (await readdir(resolve(VENDOR_DIR, dir), { withFileTypes: true, recursive: true })) as unknown as DirentLike[];
    for (const entry of entries) {
      if (!entry.isFile() || !entry.name.endsWith(".pyc")) continue;
      const parent = entry.parentPath ?? entry.path ?? resolve(VENDOR_DIR, dir);
      const full = join(parent, entry.name);
      found.set(full, (await stat(full)).mtimeMs);
    }
  }
  return found;
}

function stageOf(name: string, extraTools: readonly string[] = []): Record<string, unknown> {
  return {
    name,
    skill: "pipelines/test/" + name + "-director",
    produces: [],
    required_artifacts_in: [],
    optional_artifacts_in: [],
    required_tools: [],
    optional_tools: [],
    tools_available: [...extraTools],
    preferred_tools: [],
    fallback_tools: [],
    checkpoint_required: true,
    human_approval_default: false,
    sub_stages: [],
  };
}

function fakePayload(stagesByPipeline: Readonly<Record<string, readonly string[]>>): Record<string, unknown> {
  return {
    schema: "narralens.openmontage.upstream_read@1",
    loader: { module: "lib/pipeline_loader.py", entry: "load_pipeline_readonly", bytecode_writes: "disabled" },
    pipelines: SUPPORTED_PIPELINES.map((name) => {
      const stages = stagesByPipeline[name] ?? ["idea", "compose", "publish"];
      return {
        name,
        version: "2.0",
        category: null,
        stability: null,
        stage_order: [...stages],
        stages: stages.map((stage) => stageOf(stage)),
        required_tools: [],
        extensions: {},
        reference_input: { supported: false, analysis_tools: [] },
      };
    }),
  };
}

function fakeRunner(options: {
  readonly head?: string;
  readonly status?: string;
  readonly payload?: Record<string, unknown>;
  readonly readExitCode?: number;
}): UpstreamCommandRunner {
  return async (request: UpstreamCommandRequest) => {
    if (request.kind === "pipeline-read") {
      if (options.readExitCode !== undefined) {
        return { exitCode: options.readExitCode, stdout: "", stderr: "simulated upstream failure" };
      }
      return {
        exitCode: 0,
        stdout: JSON.stringify(options.payload ?? fakePayload({})),
        stderr: "",
      };
    }
    if (request.kind === "head-sha") {
      return { exitCode: 0, stdout: (options.head ?? PINNED_UPSTREAM_SHA) + "\n", stderr: "" };
    }
    return { exitCode: 0, stdout: options.status ?? "", stderr: "" };
  };
}

describe("C03 PipelineBridge · 只读上游读取", () => {
  let outcome: UpstreamReadOutcome;

  beforeAll(async () => {
    outcome = await new PipelineBridge({ repoRoot: REPO_ROOT }).read();
  }, 60_000);

  it("固定 SHA 命中且上游工作树干净", () => {
    expect(outcome.ok).toBe(true);
    if (!outcome.ok) return;
    expect(outcome.read.head_sha).toBe(PINNED_UPSTREAM_SHA);
    expect(outcome.read.tree_dirty).toBe(false);
    expect(outcome.read.dirty_entries).toEqual([]);
    expect(outcome.read.loader.entry).toBe("load_pipeline_readonly");
    expect(outcome.read.loader.bytecode_writes).toBe("disabled");
  });

  it("六条管线的 stage 顺序与上游一致", () => {
    expect(outcome.ok).toBe(true);
    if (!outcome.ok) return;
    expect(outcome.read.pipelines.map((item) => item.name)).toEqual([...SUPPORTED_PIPELINES]);
    for (const pipeline of outcome.read.pipelines) {
      expect(pipeline.stage_order).toEqual(EXPECTED_STAGE_ORDER[pipeline.name]);
      expect(pipeline.stages.length).toBe(pipeline.stage_order.length);
    }
  });

  it("记录 loader 与六份 YAML 的摘要，映射可回放", () => {
    expect(outcome.ok).toBe(true);
    if (!outcome.ok) return;
    expect(outcome.read.digests.loader_sha256).toMatch(/^[0-9a-f]{64}$/);
    for (const name of SUPPORTED_PIPELINES) {
      expect(outcome.read.digests.pipeline_defs[name]).toMatch(/^[0-9a-f]{64}$/);
    }
  });

  it("读取过程不向 vendor 写入字节码", async () => {
    const before = await listBytecodeFiles();
    const startedAt = Date.now();
    const again = await new PipelineBridge({ repoRoot: REPO_ROOT }).read();
    expect(again.ok).toBe(true);
    const after = await listBytecodeFiles();
    for (const [path, mtime] of after) {
      const previous = before.get(path);
      if (previous === undefined) {
        expect(path).toBe("新增字节码文件：" + path);
      } else {
        expect(mtime).toBe(previous);
      }
      expect(mtime).toBeLessThan(startedAt);
    }
  }, 60_000);
});

describe("C03 PipelineBridge · 任务类型映射", () => {
  let outcome: UpstreamReadOutcome;

  beforeAll(async () => {
    outcome = await new PipelineBridge({ repoRoot: REPO_ROOT }).read();
  }, 60_000);

  it("五种任务类型各自命中既定管线", () => {
    expect(outcome.ok).toBe(true);
    if (!outcome.ok) return;
    for (const taskType of TASK_TYPES) {
      const route = buildTaskRoute(taskType, outcome);
      expect(route.ok).toBe(true);
      expect(route.reuse_of_previous_results).toBe("allowed");
      expect(route.pipelines.map((item) => item.pipeline)).toEqual([...TASK_TYPE_PIPELINES[taskType]]);
    }
  });

  it("每个 stage 都有处置、理由、依赖与工具判定", () => {
    expect(outcome.ok).toBe(true);
    if (!outcome.ok) return;
    for (const taskType of TASK_TYPES) {
      const route = buildTaskRoute(taskType, outcome);
      for (const pipeline of route.pipelines) {
        expect(pipeline.halted).toBe(false);
        expect(pipeline.unknown_steps).toEqual([]);
        for (const step of pipeline.steps) {
          expect(["reuse", "replace", "skip"]).toContain(step.disposition);
          expect(step.reason.length).toBeGreaterThan(0);
          expect(step.path_state).toBe("mapped");
          expect(Array.isArray(step.dependencies.local)).toBe(true);
          expect(Array.isArray(step.dependencies.upstream_artifacts_in)).toBe(true);
          for (const tool of step.approved_tools) {
            expect(APPROVED_LOCAL_ANALYSIS_TOOLS).toContain(tool);
          }
        }
      }
    }
  });

  it("publish 一律禁用，且六条管线都不触发外发或合成", () => {
    expect(outcome.ok).toBe(true);
    if (!outcome.ok) return;
    const bridge = new PipelineBridge({ repoRoot: REPO_ROOT });
    expect(bridge).toBeInstanceOf(PipelineBridge);
    const mappings = outcome.read.pipelines.map((manifest) => buildPipelineMapping(manifest));
    for (const mapping of mappings) {
      for (const step of mapping.steps) {
        if (step.step === "publish") {
          expect(step.disposition).toBe("skip");
          expect(step.publish_disabled).toBe(true);
        }
        for (const tool of step.blocked_tools) {
          expect(["blocked_network", "blocked_paid_or_generation", "blocked_compose_or_render", "local_not_run_this_package", "unclassified"]).toContain(tool.classification);
        }
      }
    }
    expect(mappings.some((item) => item.disabled_steps.length > 0)).toBe(true);
  });

  it("cinematic 的 proposal.sample 子阶段已登记为跳过", () => {
    expect(outcome.ok).toBe(true);
    if (!outcome.ok) return;
    const cinematic = outcome.read.pipelines.find((item) => item.name === "cinematic");
    expect(cinematic).toBeDefined();
    if (!cinematic) return;
    const mapping = buildPipelineMapping(cinematic);
    const sample = mapping.steps.find((step) => step.step === "proposal.sample");
    expect(sample).toBeDefined();
    expect(sample?.disposition).toBe("skip");
    expect(sample?.path_state).toBe("mapped");
  });

  it("联网与付费工具登记为能力缺口，不进入批准名单", () => {
    expect(outcome.ok).toBe(true);
    if (!outcome.ok) return;
    const route = buildTaskRoute("beat_style_reference", outcome);
    const codes = route.capability_gaps.map((item) => item.code);
    expect(codes).toContain("BLOCKED_UPSTREAM_TOOLS");
    const research = route.pipelines[0]?.steps.find((step) => step.step === "research");
    expect(research?.disposition).toBe("skip");
    expect(research?.capability_gaps.some((item) => item.code === "LOCAL_EVIDENCE_ONLY")).toBe(true);
  });
});

describe("C03 PipelineBridge · 版本漂移与失败语义", () => {
  const taskType: TaskType = "travel_food";

  it("SHA 漂移时拒绝沿用旧结果并返回可恢复缺口", async () => {
    const bridge = new PipelineBridge({
      repoRoot: REPO_ROOT,
      runCommand: fakeRunner({ head: "0".repeat(40) }),
    });
    const route = await bridge.route(taskType);
    expect(route.ok).toBe(false);
    expect(route.sha_matches).toBe(false);
    expect(route.reuse_of_previous_results).toBe("refused");
    expect(route.pipelines).toEqual([]);
    const drift = route.capability_gaps.find((item) => item.code === "UPSTREAM_SHA_DRIFT");
    expect(drift?.recoverable).toBe(true);
  });

  it("上游工作树被污染时同样拒绝", async () => {
    const bridge = new PipelineBridge({
      repoRoot: REPO_ROOT,
      runCommand: fakeRunner({ status: " M lib/pipeline_loader.py\n" }),
    });
    const route = await bridge.route(taskType);
    expect(route.ok).toBe(false);
    expect(route.vendor_tree_dirty).toBe(true);
    expect(route.reuse_of_previous_results).toBe("refused");
    expect(route.capability_gaps.some((item) => item.code === "VENDOR_TREE_DIRTY")).toBe(true);
  });

  it("上游读取失败时只返回缺口，不抛错也不外发", async () => {
    const bridge = new PipelineBridge({ repoRoot: REPO_ROOT, runCommand: fakeRunner({ readExitCode: 1 }) });
    const route = await bridge.route(taskType);
    expect(route.ok).toBe(false);
    expect(route.observed_sha).toBeNull();
    expect(route.pipelines).toEqual([]);
    expect(route.capability_gaps[0]?.code).toBe("UPSTREAM_READ_FAILED");
  });

  it("既有路线来自不同上游版本时拒绝复用", async () => {
    const previous: TaskRoute = {
      schema: "narralens.openmontage.task_route@1",
      task_type: taskType,
      task_label: "旅行美食",
      task_note: "",
      pinned_sha: PINNED_UPSTREAM_SHA,
      observed_sha: "1".repeat(40),
      sha_matches: false,
      vendor_tree_dirty: false,
      reuse_of_previous_results: "refused",
      ok: false,
      pipelines: [],
      capability_gaps: [],
      upstream_digests: null,
      guardrails: {
        upstream_read_only: true,
        bytecode_writes: "disabled",
        arbitrary_command_execution: false,
        network_access: false,
        downloads: false,
        external_send: false,
        paid_calls: false,
        upstream_checkpoint_writes: false,
        publish: false,
        inputs: "只传本地文件与批准参数",
        approved_local_tools: [...APPROVED_LOCAL_ANALYSIS_TOOLS],
      },
    };
    const bridge = new PipelineBridge({ repoRoot: REPO_ROOT });
    const route = await bridge.route(taskType, { previous });
    expect(route.reuse_of_previous_results).toBe("refused");
    expect(route.pipelines).toEqual([]);
    expect(route.capability_gaps.some((item) => item.code === "REUSE_REFUSED")).toBe(true);
  }, 60_000);

  it("未知步骤停该路径，其后步骤不再评估，publish 仍禁用", async () => {
    const payload = fakePayload({
      "documentary-montage": ["idea", "scene_plan", "publish_boost", "assets", "edit", "compose"],
    });
    const bridge = new PipelineBridge({ repoRoot: REPO_ROOT, runCommand: fakeRunner({ payload }) });
    const route = await bridge.route(taskType);
    expect(route.ok).toBe(false);
    const mapping = route.pipelines[0];
    expect(mapping?.pipeline).toBe("documentary-montage");
    expect(mapping?.halted).toBe(true);
    expect(mapping?.unknown_steps).toEqual(["publish_boost"]);
    const unknown = mapping?.steps.find((step) => step.step === "publish_boost");
    expect(unknown?.disposition).toBe("halted");
    const after = mapping?.steps.filter((step) => step.order > (unknown?.order ?? 0)) ?? [];
    expect(after.length).toBeGreaterThan(0);
    for (const step of after) {
      expect(step.path_state).toBe("halted");
      if (step.publish_disabled) expect(step.disposition).toBe("skip");
      else expect(step.disposition).toBe("halted");
    }
    expect(route.capability_gaps.some((item) => item.code === "UNKNOWN_STEP")).toBe(true);
  });

  it("decideReuse 对漂移、脏树与跨版本路线一律拒绝", () => {
    const clean = { head_sha: PINNED_UPSTREAM_SHA, tree_dirty: false } as const;
    expect(decideReuse(undefined, clean as never).allowed).toBe(true);
    expect(decideReuse(undefined, { head_sha: "2".repeat(40), tree_dirty: false } as never).allowed).toBe(false);
    expect(decideReuse(undefined, { head_sha: PINNED_UPSTREAM_SHA, tree_dirty: true } as never).allowed).toBe(false);
  });
});

describe("C03 PipelineBridge · 命令与参数白名单", () => {
  const base: UpstreamCommandRequest = {
    kind: "pipeline-read",
    executable: "python3",
    args: ["-B", "-c", UPSTREAM_READ_SCRIPT, VENDOR_DIR, "clip-factory"],
    cwd: VENDOR_DIR,
    timeoutMs: 1000,
  };

  it("只接受固定脚本、固定 vendor 目录与合法管线名", () => {
    expect(() => assertApprovedCommand(base, VENDOR_DIR, "python3")).not.toThrow();
    expect(() => assertApprovedCommand({ ...base, cwd: "/tmp" }, VENDOR_DIR, "python3")).toThrow();
    expect(() => assertApprovedCommand({ ...base, args: ["-c", "import os", VENDOR_DIR, "clip-factory"] }, VENDOR_DIR, "python3")).toThrow();
    expect(() => assertApprovedCommand({ ...base, args: ["-B", "-c", UPSTREAM_READ_SCRIPT, VENDOR_DIR, "clip-factory; rm -rf /"] }, VENDOR_DIR, "python3")).toThrow();
    expect(() => assertApprovedCommand({ ...base, executable: "bash" }, VENDOR_DIR, "python3")).toThrow();
  });

  it("git 只允许 rev-parse HEAD 与 status --porcelain", () => {
    const head: UpstreamCommandRequest = { kind: "head-sha", executable: "git", args: ["rev-parse", "HEAD"], cwd: VENDOR_DIR, timeoutMs: 1000 };
    const status: UpstreamCommandRequest = { kind: "tree-status", executable: "git", args: ["status", "--porcelain"], cwd: VENDOR_DIR, timeoutMs: 1000 };
    expect(() => assertApprovedCommand(head, VENDOR_DIR, "python3")).not.toThrow();
    expect(() => assertApprovedCommand(status, VENDOR_DIR, "python3")).not.toThrow();
    expect(() => assertApprovedCommand({ ...head, args: ["push", "origin", "main"] }, VENDOR_DIR, "python3")).toThrow();
    expect(() => assertApprovedCommand({ ...status, args: ["checkout", "."] }, VENDOR_DIR, "python3")).toThrow();
  });

  it("只批准本地只读分析工具，且产物必须落在批准目录", () => {
    const root = "/mnt/c/workspace/videoworkline/Narralens/var/main-transfer/NL-015/evidence";
    const okScene = validateApprovedToolRequest(
      "scene_detect",
      { input_path: "/mnt/c/workspace/videoworkline/Narralens/var/m5-fixtures/proxy-a.mp4", output_path: root + "/scene-detect.json" },
      root,
    );
    expect(okScene.ok).toBe(true);

    const remote = validateApprovedToolRequest("scene_detect", { input_path: "https://example.com/a.mp4", output_path: root + "/x.json" }, root);
    expect(remote.ok).toBe(false);
    if (!remote.ok) expect(remote.code).toBe("INPUT_NOT_LOCAL_FILE");

    const outside = validateApprovedToolRequest("frame_sampler", { input_path: "/tmp/a.mp4", strategy: "count", output_dir: "/tmp/frames" }, root);
    expect(outside.ok).toBe(false);
    if (!outside.ok) expect(outside.code).toBe("OUTPUT_OUTSIDE_APPROVED_ROOT");

    const noOutput = validateApprovedToolRequest("scene_detect", { input_path: "/tmp/a.mp4" }, root);
    expect(noOutput.ok).toBe(false);
    if (!noOutput.ok) expect(noOutput.code).toBe("MISSING_REQUIRED_PARAM");

    const badParam = validateApprovedToolRequest("audio_probe", { input_path: "/tmp/a.mp4", project_dir: "/tmp/p" }, root);
    expect(badParam.ok).toBe(false);
    if (!badParam.ok) expect(badParam.code).toBe("PARAM_NOT_APPROVED");

    const badTool = validateApprovedToolRequest("video_downloader", { input_path: "/tmp/a.mp4" }, root);
    expect(badTool.ok).toBe(false);
    if (!badTool.ok) expect(badTool.code).toBe("TOOL_NOT_APPROVED");

    const probe = validateApprovedToolRequest("audio_probe", { input_path: "/tmp/a.mp4" }, root);
    expect(probe.ok).toBe(true);
  });
});
