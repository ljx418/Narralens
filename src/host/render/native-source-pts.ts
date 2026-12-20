/**
 * C06 · 计划层的源 PTS 读数端口（只读）。
 *
 * 变帧率必须按时间戳换算，因此计划层需要真实的源帧 PTS。本模块只做只读探测：
 * 固定 argv、不经 shell、不写任何文件、不触网、不下载。读数是否可用由
 * native-source-range-plan.ts 判定（升序、互不相同、绑定同一摘要与时间基、覆盖整片）。
 *
 * 读法固定为 ffprobe 的视频包 PTS（-show_entries packet=pts），并原样保留重复值：
 * 重复或乱序的读数由计划层拒绝，这里不做静默修复。
 */

import { execFile } from "node:child_process";
import { promisify } from "node:util";

import type { SourcePtsReading } from "./native-source-range-plan.js";

const run = promisify(execFile);

export const SOURCE_PTS_METHOD = "ffprobe-packet-pts";

export class SourcePtsReadError extends Error {
  constructor(readonly code: "FFPROBE_UNAVAILABLE" | "FFPROBE_FAILED" | "NO_VIDEO_STREAM" | "TIME_BASE_UNREADABLE", message: string) {
    super(message);
    this.name = "SourcePtsReadError";
  }
}

export interface SourcePtsReadInput {
  readonly source_id: string;
  readonly sha256: string;
  readonly absolute_path: string;
}

export type SourcePtsReader = (input: SourcePtsReadInput) => Promise<SourcePtsReading>;

export interface FfprobeSourcePtsReaderOptions {
  readonly ffprobeExecutable?: string;
  readonly timeoutMs?: number;
  readonly maxBufferBytes?: number;
}

/** 只读 ffprobe 读数实现；计划层只消费读数，不自己探测。 */
export function createFfprobeSourcePtsReader(options: FfprobeSourcePtsReaderOptions = {}): SourcePtsReader {
  const executable = options.ffprobeExecutable ?? "ffprobe";
  const timeout = options.timeoutMs ?? 120_000;
  const maxBuffer = options.maxBufferBytes ?? 256 * 1024 * 1024;

  return async (input: SourcePtsReadInput): Promise<SourcePtsReading> => {
    let version: string;
    try {
      const result = await run(executable, ["-version"], { timeout, maxBuffer });
      version = result.stdout.split("\n")[0]!.trim();
    } catch (error) {
      throw new SourcePtsReadError("FFPROBE_UNAVAILABLE", error instanceof Error ? error.message : String(error));
    }

    let timeBase: string;
    try {
      const result = await run(executable, [
        "-v", "error",
        "-select_streams", "v:0",
        "-show_entries", "stream=time_base",
        "-of", "csv=p=0",
        input.absolute_path,
      ], { timeout, maxBuffer });
      timeBase = result.stdout.split("\n").map((line) => line.trim().replace(/,$/u, "")).find((line) => line.length > 0) ?? "";
    } catch (error) {
      throw new SourcePtsReadError("FFPROBE_FAILED", error instanceof Error ? error.message : String(error));
    }
    if (timeBase.length === 0) {
      throw new SourcePtsReadError("NO_VIDEO_STREAM", "源 " + input.source_id + " 没有可读的视频流时间基");
    }
    if (!/^\d+\/\d+$/u.test(timeBase)) {
      throw new SourcePtsReadError("TIME_BASE_UNREADABLE", "源 " + input.source_id + " 的时间基不可读：" + timeBase);
    }

    let raw: string;
    try {
      const result = await run(executable, [
        "-v", "error",
        "-select_streams", "v:0",
        "-show_entries", "packet=pts",
        "-of", "csv=p=0",
        input.absolute_path,
      ], { timeout, maxBuffer });
      raw = result.stdout;
    } catch (error) {
      throw new SourcePtsReadError("FFPROBE_FAILED", error instanceof Error ? error.message : String(error));
    }

    const values: number[] = [];
    for (const line of raw.split("\n")) {
      const text = line.trim().replace(/,$/u, "");
      if (text.length === 0 || text === "N/A") continue;
      const value = Number(text);
      if (!Number.isSafeInteger(value)) {
        throw new SourcePtsReadError("FFPROBE_FAILED", "源 " + input.source_id + " 的 PTS 读数不是整数：" + text);
      }
      values.push(value);
    }
    values.sort((left, right) => left - right);

    return {
      source_id: input.source_id,
      sha256: input.sha256,
      time_base: timeBase,
      pts: values,
      method: SOURCE_PTS_METHOD,
      tool_version: version,
      covers: "whole_source",
    };
  };
}
