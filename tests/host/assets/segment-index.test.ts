import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";

import {
  SEGMENT_INDEX_SCHEMA,
  buildSegmentIndex,
  type BuildSegmentIndexOptions,
  type ScannedFile,
} from "../../../src/host/assets/segment-index.js";
import { cacheKey, type CacheIdentity, type IndexStorage } from "../../../src/host/assets/segment-index-cache.js";
import {
  decideIndexTool,
  validateIndexToolRequest,
  type MediaProbeFacts,
  type UpstreamToolOutcome,
} from "../../../src/host/assets/segment-index-tools.js";
import { PINNED_UPSTREAM_SHA, type UpstreamReadResult } from "../../../src/adapters/openmontage/upstream-readonly-reader.js";
import type { IndexLock } from "../../../src/host/assets/segment-index-lock.js";

const VENDOR_DIR = "/virtual/vendor/OpenMontage";
const INDEX_ROOT = "/virtual/index";

function sha256(text: string): string {
  return createHash("sha256").update(text).digest("hex");
}

interface MemoryWorld {
  readonly files: Map<string, string>;
  readonly digests: Map<string, string>;
  readonly unstable: Set<string>;
  readonly hashCalls: Map<string, number>;
  readonly written: Map<string, string>;
  readonly storage: IndexStorage;
}

function createMemoryWorld(): MemoryWorld {
  const files = new Map<string, string>();
  const digests = new Map<string, string>();
  const unstable = new Set<string>();
  const hashCalls = new Map<string, number>();
  const written = new Map<string, string>();
  const storage: IndexStorage = {
    async readText(path: string): Promise<string | null> {
      return files.get(path) ?? null;
    },
    async writeTextAtomic(path: string, text: string): Promise<void> {
      files.set(path, text);
      written.set(path, text);
    },
    async hashFile(path: string): Promise<string> {
      const seen = (hashCalls.get(path) ?? 0) + 1;
      hashCalls.set(path, seen);
      const override = digests.get(path);
      // unstable 路径模拟“索引期间源被改动”：第一次读到登记摘要，之后读到新摘要。
      if (override !== undefined) return unstable.has(path) && seen > 1 ? sha256(override + ":changed") : override;
      return sha256(files.get(path) ?? path);
    },
    async fileBytes(path: string): Promise<number | null> {
      const text = files.get(path);
      return text === undefined ? null : Buffer.byteLength(text);
    },
    async ensureDir(): Promise<void> {
      /* 内存世界没有目录 */
    },
  };
  return { files, digests, unstable, hashCalls, written, storage };
}

function makeProbe(overrides: Partial<MediaProbeFacts> = {}): MediaProbeFacts {
  return {
    ok: true,
    error_code: null,
    error_detail: null,
    duration_us: 10_000_000,
    time_base: "1/1000",
    width: 1280,
    height: 720,
    display_width: 1280,
    display_height: 720,
    rotation_degrees: null,
    orientation: "landscape",
    avg_frame_rate: "30/1",
    r_frame_rate: "30/1",
    frame_rate_kind: "constant_by_rate",
    video_stream_count: 1,
    audio_stream_count: 0,
    video_codec: "h264",
    audio_codec: null,
    audio_sample_rate: null,
    audio_channels: null,
    nb_frames: 300,
    ...overrides,
  };
}

function brokenProbe(detail: string): MediaProbeFacts {
  return makeProbe({
    ok: false,
    error_code: "SOURCE_UNREADABLE",
    error_detail: detail,
    duration_us: null,
    time_base: null,
    width: null,
    height: null,
    display_width: null,
    display_height: null,
    orientation: "UNKNOWN",
    avg_frame_rate: null,
    r_frame_rate: null,
    frame_rate_kind: "UNKNOWN",
    video_stream_count: 0,
    audio_stream_count: 0,
    video_codec: null,
    nb_frames: null,
  });
}

interface ToolCallRecord {
  readonly tool: string;
  readonly params: Readonly<Record<string, unknown>>;
}

function createFakeTools(world: MemoryWorld, options: {
  readonly scenes?: readonly { start: number; end: number }[];
  readonly silent?: boolean;
} = {}): {
  readonly calls: ToolCallRecord[];
  readonly runTool: (invocation: { tool: string; params: Readonly<Record<string, unknown>> }) => Promise<UpstreamToolOutcome>;
} {
  const calls: ToolCallRecord[] = [];
  const scenes = options.scenes ?? [{ start: 0, end: 4 }, { start: 4, end: 10 }];
  const runTool = async (invocation: { tool: string; params: Readonly<Record<string, unknown>> }): Promise<UpstreamToolOutcome> => {
    calls.push({ tool: invocation.tool, params: invocation.params });
    const params = invocation.params;
    if (invocation.tool === "scene_detect") {
      const outputPath = String(params["output_path"]);
      world.files.set(outputPath, JSON.stringify({ scenes }));
      return {
        tool: "scene_detect",
        ok: true,
        tool_version: "0.1.0",
        data: {
          method: "ffmpeg",
          scene_count: scenes.length,
          scenes: scenes.map((scene, index) => ({
            index,
            start_seconds: scene.start,
            end_seconds: scene.end,
            duration_seconds: scene.end - scene.start,
          })),
          output: outputPath,
        },
        artifacts: [outputPath],
        error: null,
        exit_code: 0,
        approved_by: "nl015_policy",
      };
    }
    if (invocation.tool === "frame_sampler") {
      const outputDir = String(params["output_dir"]);
      const timestamps = (params["timestamps"] as number[]) ?? [];
      const frames = timestamps.map((timestamp, index) => {
        const path = outputDir + "/frame_" + String(index).padStart(4, "0") + ".jpg";
        world.files.set(path, "jpeg:" + path);
        return { path, timestamp_seconds: timestamp, index };
      });
      return {
        tool: "frame_sampler",
        ok: true,
        tool_version: "0.1.0",
        data: { strategy: "timestamps", frame_count: frames.length, frames, output_dir: outputDir },
        artifacts: [outputDir],
        error: null,
        exit_code: 0,
        approved_by: "nl015_policy",
      };
    }
    if (invocation.tool === "audio_probe") {
      return {
        tool: "audio_probe",
        ok: true,
        tool_version: "0.1.0",
        data: { duration_seconds: 10, stream_count: 2, audio: { codec: "aac", sample_rate: 48000, channels: 2 } },
        artifacts: [],
        error: null,
        exit_code: 0,
        approved_by: "nl015_policy",
      };
    }
    if (invocation.tool === "audio_energy") {
      const loudness = options.silent === true ? -120.7 : -18.2;
      const profile = Array.from({ length: 10 }, (_unused, second) => ({
        time_seconds: second,
        loudness_lufs: loudness,
        active: options.silent !== true,
      }));
      return {
        tool: "audio_energy",
        ok: true,
        tool_version: "0.1.0",
        data: {
          analysis: {
            threshold_lufs: -40,
            total_seconds: 10,
            active_seconds: options.silent === true ? 0 : 10,
            peak_loudness_lufs: loudness,
          },
          energy_profile: profile,
        },
        artifacts: [],
        error: null,
        exit_code: 0,
        approved_by: "nl015_policy",
      };
    }
    if (invocation.tool === "transcriber") {
      const outputDir = String(params["output_dir"]);
      const transcriptPath = outputDir + "/source_transcript.json";
      world.files.set(transcriptPath, "{}");
      return {
        tool: "transcriber",
        ok: true,
        tool_version: "0.1.0",
        data: {
          language: "zh",
          model_size: String(params["model_size"]),
          duration_seconds: 10,
          segments: [{ id: 0, start: 4.2, end: 6.4, text: "测试原声" }],
        },
        artifacts: [transcriptPath],
        error: null,
        exit_code: 0,
        approved_by: "nl016_extension",
      };
    }
    return {
      tool: invocation.tool,
      ok: false,
      tool_version: null,
      data: null,
      artifacts: [],
      error: "TOOL_NOT_APPROVED: 未登记工具",
      exit_code: -1,
      approved_by: null,
    };
  };
  return { calls, runTool };
}

function upstream(): UpstreamReadResult {
  return {
    schema: "narralens.openmontage.upstream_read@1",
    vendor_dir: VENDOR_DIR,
    head_sha: PINNED_UPSTREAM_SHA,
    tree_dirty: false,
    dirty_entries: [],
    loader: { module: "lib/pipeline_loader.py", entry: "load_pipeline_readonly", bytecode_writes: "disabled" },
    digests: { loader_sha256: sha256("loader"), pipeline_defs: {} },
    pipelines: [],
  } as unknown as UpstreamReadResult;
}

function baseOptions(world: MemoryWorld, overrides: Partial<BuildSegmentIndexOptions> = {}): BuildSegmentIndexOptions {
  return {
    roots: ["/virtual/root-a"],
    indexRoot: INDEX_ROOT,
    vendorDir: VENDOR_DIR,
    dependencies: {
      storage: world.storage,
      listFiles: async (root: string): Promise<readonly ScannedFile[]> => {
        if (root === "/virtual/root-a") {
          return [
            { relative_path: "a.mp4", bytes: 100, kind: "file" },
            { relative_path: "a-copy.mp4", bytes: 100, kind: "file" },
            { relative_path: "notes.json", bytes: 10, kind: "file" },
            { relative_path: "link.mp4", bytes: 0, kind: "symlink" },
          ];
        }
        return [];
      },
      probe: async (path: string): Promise<MediaProbeFacts> => makeProbe(),
      locateFrame: async (_path: string, timestampUs: number) => ({
        pts: Math.round(timestampUs / 1000),
        pts_us: timestampUs,
        pict_type: "I",
      }),
      observeUpstream: async () => upstream(),
      transcriptionProbe: async () => ({ local_module: true, local_model: true, detail: "" }),
      lock: (): IndexLock => ({ kind: "host-lease", detail: "test-lock", release: () => undefined }),
      now: () => new Date("2026-12-18T00:00:00.000Z"),
    },
    ...overrides,
  };
}

function seedSources(world: MemoryWorld): void {
  world.digests.set("/virtual/root-a/a.mp4", sha256("source-a"));
  world.digests.set("/virtual/root-a/a-copy.mp4", sha256("source-a"));
}

describe("SegmentIndex · 去重与扫描", () => {
  it("按 sha256 去重，canonical 取 UTF-8 字节序最小路径，并记录重复项与非媒体文件", async () => {
    const world = createMemoryWorld();
    world.digests.set("/virtual/root-a/a.mp4", sha256("source-a"));
    world.digests.set("/virtual/root-a/copy-of-a.mp4", sha256("source-a"));
    const tools = createFakeTools(world);
    const result = await buildSegmentIndex(baseOptions(world, {
      dependencies: {
        ...baseOptions(world).dependencies!,
        runTool: tools.runTool,
        listFiles: async (): Promise<readonly ScannedFile[]> => [
          { relative_path: "copy-of-a.mp4", bytes: 100, kind: "file" },
          { relative_path: "a.mp4", bytes: 100, kind: "file" },
          { relative_path: "notes.json", bytes: 10, kind: "file" },
          { relative_path: "link.mp4", bytes: 0, kind: "symlink" },
        ],
      },
    }));
    expect(result.ok).toBe(true);
    expect(result.index?.sources).toHaveLength(1);
    const source = result.index!.sources[0]!;
    // canonical 规则是绝对路径的 UTF-8 字节序最小者，与扫描顺序无关。
    expect(source.relative_path).toBe("a.mp4");
    expect(source.duplicates.map((item) => item.relative_path)).toEqual(["copy-of-a.mp4"]);
    expect(result.index?.skipped.map((item) => item.reason).sort()).toEqual(["NOT_MEDIA_EXTENSION", "SYMLINK"]);
    expect(source.sha256).toBe(sha256("source-a"));
    expect(source.source_id).toBe("src_" + sha256("source-a").slice(0, 32));
  });

  it("坏片只隔离自身，不中断整批", async () => {
    const world = createMemoryWorld();
    world.digests.set("/virtual/root-a/a.mp4", sha256("source-a"));
    world.digests.set("/virtual/root-a/a-copy.mp4", sha256("broken"));
    const tools = createFakeTools(world);
    const result = await buildSegmentIndex(baseOptions(world, {
      dependencies: {
        ...baseOptions(world).dependencies!,
        runTool: tools.runTool,
        probe: async (path: string) => (path.endsWith("a-copy.mp4") ? brokenProbe("moov atom not found") : makeProbe()),
      },
    }));
    expect(result.ok).toBe(true);
    const isolated = result.index!.sources.find((item) => item.status === "isolated");
    const indexed = result.index!.sources.find((item) => item.status === "indexed");
    expect(isolated?.error?.code).toBe("SOURCE_UNREADABLE");
    expect(isolated?.segments).toHaveLength(0);
    expect(indexed?.segments.length).toBeGreaterThan(0);
    expect(result.gaps.some((item) => item.code === "SOURCE_UNREADABLE")).toBe(true);
  });
});

describe("SegmentIndex · 片段时码与证据", () => {
  it("片段是半开 PTS 区间，关键帧带源内实际 PTS，无证据字段保持 UNKNOWN", async () => {
    const world = createMemoryWorld();
    seedSources(world);
    const tools = createFakeTools(world);
    const result = await buildSegmentIndex(baseOptions(world, {
      dependencies: { ...baseOptions(world).dependencies!, runTool: tools.runTool },
    }));
    const segments = result.index!.sources[0]!.segments;
    expect(segments).toHaveLength(2);
    expect(segments[0]!.start_pts).toBe(0);
    expect(segments[0]!.end_pts).toBe(4000);
    expect(segments[1]!.start_pts).toBe(4000);
    expect(segments[1]!.end_pts).toBe(10000);
    expect(segments[0]!.time_base).toBe("1/1000");
    for (const segment of segments) {
      expect(segment.end_pts).toBeGreaterThan(segment.start_pts);
      expect(segment.people_action).toBe("UNKNOWN");
      expect(segment.sharpness).toBe("UNKNOWN");
      expect(segment.rights.state).toBe("UNKNOWN");
      for (const keyframe of segment.keyframes) {
        expect(keyframe.located).toBe(true);
        expect(keyframe.within_segment).toBe(true);
        expect(keyframe.pts).toBeGreaterThanOrEqual(segment.start_pts);
        expect(keyframe.pts).toBeLessThan(segment.end_pts);
      }
    }
    // 相邻片段首尾相接但不重叠（半开区间）
    expect(segments[0]!.end_pts).toBe(segments[1]!.start_pts);
    expect(result.index!.sources[0]!.origin.label).toBe("UNLABELED_SOURCE");
  });

  it("无音轨源不调用声音工具，声音状态为 no_audio_stream", async () => {
    const world = createMemoryWorld();
    seedSources(world);
    const tools = createFakeTools(world);
    const result = await buildSegmentIndex(baseOptions(world, {
      dependencies: { ...baseOptions(world).dependencies!, runTool: tools.runTool },
    }));
    expect(tools.calls.map((item) => item.tool)).not.toContain("audio_energy");
    expect(result.index!.sources[0]!.audio?.state).toBe("no_audio_stream");
    expect(result.index!.sources[0]!.transcript?.state).toBe("no_audio_stream");
  });

  it("静音音轨判为 silent，并给出响度证据", async () => {
    const world = createMemoryWorld();
    seedSources(world);
    const tools = createFakeTools(world, { silent: true });
    const result = await buildSegmentIndex(baseOptions(world, {
      dependencies: {
        ...baseOptions(world).dependencies!,
        runTool: tools.runTool,
        probe: async () => makeProbe({ audio_stream_count: 1, audio_codec: "aac" }),
      },
    }));
    const source = result.index!.sources[0]!;
    expect(source.audio?.state).toBe("silent");
    expect(source.audio?.evidence).toBe("AUDIO_ENERGY_PROFILE");
    expect(source.segments[0]!.sound.state).toBe("silent");
  });

  it("转写不可用时登记 TRANSCRIPT_UNAVAILABLE，且不调用 transcriber", async () => {
    const world = createMemoryWorld();
    seedSources(world);
    const tools = createFakeTools(world);
    const result = await buildSegmentIndex(baseOptions(world, {
      dependencies: {
        ...baseOptions(world).dependencies!,
        runTool: tools.runTool,
        probe: async () => makeProbe({ audio_stream_count: 1, audio_codec: "aac" }),
        transcriptionProbe: async () => ({ local_module: true, local_model: false, detail: "MODEL_UNAVAILABLE_OFFLINE" }),
      },
    }));
    expect(tools.calls.map((item) => item.tool)).not.toContain("transcriber");
    expect(result.index!.sources[0]!.transcript?.state).toBe("unavailable");
    expect(result.gaps.some((item) => item.code === "TRANSCRIPT_UNAVAILABLE")).toBe(true);
    expect(result.index!.sources[0]!.segments[0]!.uncertain_intervals.some((item) => item.reason === "TRANSCRIPT_UNAVAILABLE")).toBe(true);
  });

  it("本地离线转写可用时按片段给出原声，且不外发", async () => {
    const world = createMemoryWorld();
    seedSources(world);
    const tools = createFakeTools(world);
    const result = await buildSegmentIndex(baseOptions(world, {
      dependencies: {
        ...baseOptions(world).dependencies!,
        runTool: tools.runTool,
        probe: async () => makeProbe({ audio_stream_count: 1, audio_codec: "aac" }),
      },
    }));
    const transcriberCall = tools.calls.find((item) => item.tool === "transcriber");
    expect(transcriberCall?.params["diarize"]).toBe(false);
    const segments = result.index!.sources[0]!.segments;
    expect(segments[1]!.transcript.state).toBe("present");
    expect(segments[1]!.transcript.segments[0]!.text).toBe("测试原声");
    expect(segments[0]!.transcript.state).toBe("empty");
  });
});

describe("SegmentIndex · 缓存与复用", () => {
  it("缓存键覆盖源摘要、工具版本、区间与选项", () => {
    const base: CacheIdentity = {
      schema: "narralens.segment-index.cache@1",
      source_sha256: sha256("a"),
      tool: "frame_sampler",
      tool_file_sha256: sha256("tool"),
      upstream_sha: PINNED_UPSTREAM_SHA,
      runner_version: "1",
      runner_script_sha256: sha256("script"),
      interval: { start_pts: 0, end_pts: 4000, time_base: "1/1000" },
      options: { strategy: "timestamps", timestamps_us: [100000] },
    };
    const key = cacheKey(base);
    expect(key).toMatch(/^[0-9a-f]{64}$/u);
    expect(cacheKey({ ...base, source_sha256: sha256("b") })).not.toBe(key);
    expect(cacheKey({ ...base, tool_file_sha256: sha256("tool2") })).not.toBe(key);
    expect(cacheKey({ ...base, upstream_sha: sha256("drift") })).not.toBe(key);
    expect(cacheKey({ ...base, runner_version: "2" })).not.toBe(key);
    expect(cacheKey({ ...base, runner_script_sha256: sha256("script2") })).not.toBe(key);
    expect(cacheKey({ ...base, interval: { start_pts: 0, end_pts: 4001, time_base: "1/1000" } })).not.toBe(key);
    expect(cacheKey({ ...base, options: { strategy: "timestamps", timestamps_us: [200000] } })).not.toBe(key);
    expect(cacheKey({ ...base })).toBe(key);
  });

  it("第二次运行复用未变片段，索引字节一致且不再实调工具", async () => {
    const world = createMemoryWorld();
    seedSources(world);
    const tools = createFakeTools(world);
    const options = baseOptions(world, { dependencies: { ...baseOptions(world).dependencies!, runTool: tools.runTool } });
    const first = await buildSegmentIndex(options);
    const callsAfterFirst = tools.calls.length;
    expect(first.ok).toBe(true);
    expect(first.run_log?.executed_count).toBe(callsAfterFirst);
    const second = await buildSegmentIndex(options);
    expect(second.ok).toBe(true);
    expect(tools.calls.length).toBe(callsAfterFirst);
    expect(second.run_log?.reused_count).toBe(callsAfterFirst);
    expect(second.index_text).toBe(first.index_text);
    expect(second.index?.schema).toBe(SEGMENT_INDEX_SCHEMA);
  });

  it("源变化只失效关联项，其他源仍复用", async () => {
    const world = createMemoryWorld();
    world.digests.set("/virtual/root-a/a.mp4", sha256("source-a"));
    world.digests.set("/virtual/root-a/a-copy.mp4", sha256("source-b"));
    const tools = createFakeTools(world);
    const options = baseOptions(world, { dependencies: { ...baseOptions(world).dependencies!, runTool: tools.runTool } });
    const first = await buildSegmentIndex(options);
    expect(first.index?.sources).toHaveLength(2);
    const before = tools.calls.length;
    // 只改一个源的摘要：它对应的缓存键失效，另一个源仍然命中。
    world.digests.set("/virtual/root-a/a.mp4", sha256("source-a2"));
    const second = await buildSegmentIndex(options);
    expect(second.ok).toBe(true);
    const executed = second.run_log!.tool_calls.filter((item) => !item.reused);
    expect(executed.length).toBeGreaterThan(0);
    expect(executed.every((item) => item.source_id === "src_" + sha256("source-a2").slice(0, 32))).toBe(true);
    expect(tools.calls.length).toBeGreaterThan(before);
    const reused = second.run_log!.tool_calls.filter((item) => item.reused);
    expect(reused.some((item) => item.source_id === "src_" + sha256("source-b").slice(0, 32))).toBe(true);
  });

  it("索引期间源变化时作废该源派生结果", async () => {
    const world = createMemoryWorld();
    seedSources(world);
    world.unstable.add("/virtual/root-a/a.mp4");
    world.unstable.add("/virtual/root-a/a-copy.mp4");
    const tools = createFakeTools(world);
    const result = await buildSegmentIndex(baseOptions(world, {
      dependencies: { ...baseOptions(world).dependencies!, runTool: tools.runTool },
    }));
    expect(result.ok).toBe(true);
    const source = result.index!.sources[0]!;
    expect(source.status).toBe("invalidated");
    expect(source.verified_unchanged).toBe(false);
    expect(source.segments).toHaveLength(0);
    expect(result.gaps.some((item) => item.code === "SOURCE_CHANGED_DURING_INDEX")).toBe(true);
  });
});

describe("SegmentIndex · 拒绝路径", () => {
  it("锁不可用时不写任何文件", async () => {
    const world = createMemoryWorld();
    seedSources(world);
    const result = await buildSegmentIndex(baseOptions(world, {
      dependencies: {
        ...baseOptions(world).dependencies!,
        lock: () => {
          throw new Error("HOST_LEASE_UNAVAILABLE: CHECKPOINT_DIRECTORY_UNVERIFIED");
        },
      },
    }));
    expect(result.ok).toBe(false);
    expect(result.index).toBeNull();
    expect(result.gaps[0]!.code).toBe("INDEX_LOCK_UNAVAILABLE");
    expect(world.written.size).toBe(0);
  });

  it("索引根与源目录重叠时拒绝", async () => {
    const world = createMemoryWorld();
    seedSources(world);
    const result = await buildSegmentIndex(baseOptions(world, { indexRoot: "/virtual/root-a/index" }));
    expect(result.ok).toBe(false);
    expect(result.gaps[0]!.code).toBe("INDEX_ROOT_OVERLAP");
    expect(world.written.size).toBe(0);
  });

  it("上游版本漂移时拒绝沿用旧结果", async () => {
    const world = createMemoryWorld();
    seedSources(world);
    const result = await buildSegmentIndex(baseOptions(world, {
      dependencies: {
        ...baseOptions(world).dependencies!,
        observeUpstream: async () => ({ ...upstream(), head_sha: sha256("drift") }) as unknown as UpstreamReadResult,
      },
    }));
    expect(result.ok).toBe(false);
    expect(result.gaps[0]!.code).toBe("UPSTREAM_SHA_DRIFT");
    expect(world.written.size).toBe(0);
  });

  it("工具与参数默认拒绝；转写只在本地离线可用且 NL-015 未改判时扩展批准", () => {
    const root = "/virtual/index";
    expect(validateIndexToolRequest("video_downloader", { input_path: "/virtual/root-a/a.mp4" }, root).ok).toBe(false);
    expect(validateIndexToolRequest("scene_detect", { input_path: "/virtual/root-a/a.mp4", output_path: root + "/x.json", evil: 1 }, root).ok).toBe(false);
    expect(validateIndexToolRequest("scene_detect", { input_path: "https://example.invalid/a.mp4", output_path: root + "/x.json" }, root).ok).toBe(false);
    expect(validateIndexToolRequest("scene_detect", { input_path: "/virtual/root-a/a.mp4", output_path: "/etc/passwd" }, root).ok).toBe(false);
    const approved = validateIndexToolRequest("scene_detect", { input_path: "/virtual/root-a/a.mp4", output_path: root + "/x.json" }, root);
    expect(approved.ok).toBe(true);

    expect(decideIndexTool("transcriber").approved).toBe(false);
    expect(decideIndexTool("transcriber", { local_module: true, local_model: false, detail: "MODEL_UNAVAILABLE_OFFLINE" }).approved).toBe(false);
    const extended = decideIndexTool("transcriber", { local_module: true, local_model: true, detail: "" });
    expect(extended.approved).toBe(true);
    expect(validateIndexToolRequest(
      "transcriber",
      { input_path: "/virtual/root-a/a.mp4", model_size: "base", diarize: false, output_dir: root + "/t" },
      root,
      { local_module: true, local_model: true, detail: "" },
    ).ok).toBe(true);
    expect(validateIndexToolRequest(
      "transcriber",
      { input_path: "/virtual/root-a/a.mp4", model_size: "base", diarize: true, output_dir: root + "/t" },
      root,
      { local_module: true, local_model: true, detail: "" },
    ).ok).toBe(false);
    expect(validateIndexToolRequest(
      "transcriber",
      { input_path: "/virtual/root-a/a.mp4", model_size: "/local/path", output_dir: root + "/t" },
      root,
      { local_module: true, local_model: true, detail: "" },
    ).ok).toBe(false);
  });
});

describe("30fps proxy scene boundaries", () => {
  it.each([
    [true, 169, 5.633, 507000],
    [false, 169, 5.633, 506970],
    [true, 168, 5.633, 506970],
    [true, 169, 5.600, 504000],
  ] as const)("proxy=%s frames=%i end=%f", async (proxy30, count, end, expected) => {
    const world = createMemoryWorld();
    seedSources(world);
    const tools = createFakeTools(world, { scenes: [{start: 0, end}] });
    const options = baseOptions(world);
    const result = await buildSegmentIndex({
      ...options, sceneDetect: { proxy30 }, keyframes: { maxSegments: 0 },
      dependencies: { ...options.dependencies!, runTool: tools.runTool,
        probe: async () => makeProbe({ duration_us: 5633333, time_base: "1/90000", nb_frames: count }) },
    });
    expect(result.index?.sources[0]?.segments[0]?.end_pts).toBe(expected);
  });
});
