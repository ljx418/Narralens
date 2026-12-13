import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import type { Writable } from "node:stream";
import {
  awaitChildExit,
  pinProcessIdentity,
  renderStartPermitPath,
  signalPinnedGroup,
} from "../render/native-renderer.js";
import type { QCItem, Ref, RenderSpec } from "../../contracts/agent-driven-types.js";
import { PACKAGE_ROLES, packageRefId } from "./package-layout.js";

/** The wrapper that starts the real tool once the permit gate has let this process run. */
const MEDIA_TOOL_EXEC_URL = new URL("./media-tool-exec.cjs", import.meta.url);

/** The absolute path of the media tool execution wrapper. */
export function mediaToolExecPath(): string {
  return fileURLToPath(MEDIA_TOOL_EXEC_URL);
}

/** How long a media tool may wait for its durable binding before it is refused. */
export const MEDIA_TOOL_START_PERMIT_TIMEOUT_MS = 30_000;

/**
 * The quality control of a rendered film.
 *
 * Four things have to be true before a delivery may exist, and all four are checked
 * against the bytes themselves rather than against what the renderer reported:
 *
 * 1. The container really is the container the spec named, with the codecs, the size and
 *    the frame rate the spec named, and with exactly the streams the spec named. A
 *    renderer that wrote something else — or a file that was truncated after it was
 *    written — is caught here.
 * 2. The whole file decodes. Not the first ten seconds: every frame, every stream. A
 *    file whose header is intact and whose tail is garbage passes a probe and fails a
 *    decode, and a delivery that only passes the probe is a delivery nobody watched.
 * 3. The film is as long as the immutable native document says it is. A file that
 *    decodes and holds fewer frames than the film has is a shortened film, and a
 *    shortened film that nobody asked for is not a delivery.
 * 4. Every supplement is the file it claims to be, and every supplement that was
 *    promised is there. A package whose licence file was swapped for another project's
 *    is not the package that was cleared, and a package without the promised
 *    subtitles is not the delivery that was promised.
 *
 * A failing check is a `block`, never a silent pass. `warn` exists for facts a person
 * has to act on, and `not_applicable` for checks that genuinely do not apply — with a
 * reason, because "not applicable" without a reason is how a skipped check becomes an
 * invisible one.
 */

/** The result of running one media tool. */
export interface ToolResult {
  /** The exit code, or null when the process was killed by a signal. */
  readonly code: number | null;
  readonly signal: string | null;
  readonly stdout: string;
  readonly stderr: string;
  /** Real runners always supply this; false means MAIN must retain the attempt. */
  readonly group_settled?: boolean;
}

/**
 * How a media tool is run.
 *
 * The interface exists so the checks can be exercised without a real encoder: the
 * failure modes that matter (a nonzero exit, a truncated file, an error line) are
 * produced by the tool, and a stub that returns "fine" would prove nothing. The default
 * implementation runs the real tools.
 */
export interface MediaToolRunner {
  run(
    tool: "ffprobe" | "ffmpeg",
    args: readonly string[],
    options: {
      readonly timeout_ms: number;
      readonly signal: AbortSignal | undefined;
      /** The durable handshake for the process that is about to be spawned. */
      readonly on_process?: (pid: number) => void | Promise<void>;
      /** How long the tool may wait for its binding before it is refused and stopped. */
      readonly start_permit_timeout_ms?: number;
    },
  ): Promise<ToolResult>;
}

/**
 * The real tools, run without a shell and only after they are bound to their job.
 *
 * The tool is NOT started directly. A node wrapper is started with the same preloaded
 * start permit the native renderer uses, and that gate blocks the whole process on a
 * private permit pipe until the durable binding of THIS exact process really succeeded.
 * The tool name and every argument still travel as one argv item each, so nothing can
 * become shell syntax, and the tool is started inside the wrapper's own process group -
 * the group whose identity this Host pinned - so a group signal reaches it and nothing
 * runs outside the verified group.
 *
 * When the binding fails, times out, or the Host dies, the permit pipe closes, the tool
 * never starts, and the answer says whether the end of the group could be confirmed: an
 * unconfirmed end stays a reconciliation and is never an ordinary failure.
 */
export const realMediaToolRunner: MediaToolRunner = {
  async run(tool, args, options) {
    if (options.signal?.aborted) {
      return { code: null, signal: "SIGTERM", stdout: "", stderr: "cancelled before start", group_settled: true };
    }
    const controller = new AbortController();
    const signal = options.signal === undefined ? controller.signal : AbortSignal.any([options.signal, controller.signal]);
    const child = spawn(process.execPath, [
      "--require", renderStartPermitPath(),
      mediaToolExecPath(),
      tool, ...args,
    ], {
      windowsHide: true, detached: true,
      // The fourth descriptor is the private start permit: the preloaded gate blocks
      // this process on it, so no media tool exists before the process is bound.
      stdio: ["ignore", "pipe", "pipe", "pipe"],
      env: { PATH: process.env.PATH ?? "/usr/bin:/bin", LANG: "C", TMPDIR: process.env.TMPDIR ?? "/tmp" },
    });
    const permit = child.stdio[3] as Writable | null;
    permit?.on("error", () => { /* the permit was not delivered: the gate refuses */ });
    let permitted = false;
    const grantStart = (): void => {
      if (permitted) return;
      permitted = true;
      permit?.end("go\n");
    };
    const refuseStart = (): void => {
      if (permitted) return;
      permitted = true;
      // End of file is a refusal: the gate exits before the wrapper's own body runs.
      permit?.end();
    };

    const streams: { stdout: Buffer[]; stderr: Buffer[] } = { stdout: [], stderr: [] };
    let bytes = 0;
    let overflow = false;
    const collect = (name: keyof typeof streams) => (chunk: Buffer): void => {
      if (overflow) return;
      bytes += chunk.byteLength;
      if (bytes > 16 * 1024 * 1024) { overflow = true; controller.abort(); return; }
      streams[name].push(chunk);
    };
    child.stdout?.on("data", collect("stdout"));
    child.stderr?.on("data", collect("stderr"));

    // The identity of the process that was just spawned is pinned while it is certainly
    // the process this Host started; every later signal is decided against that epoch.
    const spawnedPid = child.pid;
    const pinned = spawnedPid === undefined ? null : pinProcessIdentity(spawnedPid);

    if (options.on_process !== undefined && spawnedPid !== undefined) {
      let timer: NodeJS.Timeout | undefined;
      const outcome = await Promise.race([
        Promise.resolve().then(() => options.on_process?.(spawnedPid)).then(() => "bound" as const, () => "unbound" as const),
        new Promise<"timeout">((settle) => {
          timer = setTimeout(() => settle("timeout"), options.start_permit_timeout_ms ?? MEDIA_TOOL_START_PERMIT_TIMEOUT_MS);
        }),
      ]);
      if (timer !== undefined) clearTimeout(timer);
      if (outcome !== "bound") {
        // An unbound tool may not keep running, and it never started: the permit is
        // refused first, the group is stopped only while it is still provably this
        // process's group, and the answer says whether that end could be confirmed.
        refuseStart();
        signalPinnedGroup(pinned, "SIGKILL");
        const stopped = await awaitChildExit(child, {
          signal: undefined, timeout_ms: options.timeout_ms, pinned,
        });
        return {
          code: null,
          signal: "SIGKILL",
          stdout: "",
          stderr: outcome === "timeout"
            ? "the media tool process could not be bound to its job in time"
            : "the media tool process could not be bound to its job",
          group_settled: stopped.group_settled,
        };
      }
    }
    grantStart();

    const exited = await awaitChildExit(child, { signal, timeout_ms: options.timeout_ms, pinned });
    return {
      code: exited.timedOut || overflow || !exited.group_settled ? null : exited.code,
      signal: exited.signal,
      stdout: Buffer.concat(streams.stdout).toString("utf8"),
      stderr: overflow ? "media tool exceeded its output limit" : Buffer.concat(streams.stderr).toString("utf8"),
      group_settled: exited.group_settled,
    };
  },
};

/** What the probe found in the media. */
export interface ProbeFacts {
  readonly container: string;
  readonly video_codec: string | null;
  readonly audio_codec: string | null;
  readonly width: number | null;
  readonly height: number | null;
  readonly fps_numerator: number | null;
  readonly fps_denominator: number | null;
  readonly frames: number | null;
  readonly duration_seconds: number | null;
  readonly video_streams: number;
  readonly audio_streams: number;
  readonly other_streams: number;
}

/** One supplement that has to travel with the package. */
export interface SupplementCheck {
  readonly id: string;
  /** The role the supplement fills, when it has one. */
  readonly role: string;
  readonly sha256: string;
  readonly bytes: number;
  /** The digest the bytes actually have. `null` when they could not be read. */
  readonly actual_sha256: string | null;
  readonly actual_bytes: number | null;
}

/** What the QC is given. */
export interface QcInput {
  readonly media_path: string;
  /**
   * The delivery the checks belong to.
   *
   * The evidence references carry the delivery's own id, so that two deliveries never
   * name the same artefact.
   */
  readonly delivery_id: string;
  readonly render_spec: RenderSpec;
  readonly supplements: readonly SupplementCheck[];
  /** The roles that have to be in the package. One that is missing blocks the delivery. */
  readonly required_supplements: readonly string[];
  /** How many frames the immutable native document says the film has. */
  readonly expected_frames: number | undefined;
  /** How long the immutable native document says the film is. */
  readonly expected_duration_seconds: number | undefined;
  readonly runner: MediaToolRunner;
  readonly timeout_ms: number;
  readonly signal: AbortSignal | undefined;
}

/** The result of the quality control. */
export interface QcResult {
  readonly items: readonly QCItem[];
  /** True when at least one check blocked. */
  readonly blocked: boolean;
  /** The probe's own output, kept as the evidence of the container checks. */
  readonly probe_bytes: Buffer;
  /** The decoder's own output, kept as the evidence of the full decode. */
  readonly decode_bytes: Buffer;
  readonly probe: ProbeFacts | null;
  readonly requires_reconciliation: boolean;
}

/** The digest of a buffer, as a `Ref` carries it. */
function refFor(id: string, bytes: Buffer): Ref {
  return { id, version: 1, sha256: createHash("sha256").update(bytes).digest("hex") };
}

function parseProbe(stdout: string): ProbeFacts | null {
  let parsed: {
    format?: { format_name?: unknown; duration?: unknown };
    streams?: Array<{
      codec_type?: unknown; codec_name?: unknown; width?: unknown; height?: unknown;
      r_frame_rate?: unknown; avg_frame_rate?: unknown; nb_read_frames?: unknown;
    }>;
  };
  try { parsed = JSON.parse(stdout) as typeof parsed; }
  catch { return null; }
  const streams = parsed.streams ?? [];
  const video = streams.find((stream) => stream.codec_type === "video");
  const audio = streams.find((stream) => stream.codec_type === "audio");
  const rate = String(video?.avg_frame_rate ?? video?.r_frame_rate ?? "0/1");
  const [numerator, denominator] = rate.split("/").map((part) => Number(part));
  const frames = Number(video?.nb_read_frames);
  const duration = Number(parsed.format?.duration);
  return {
    container: String(parsed.format?.format_name ?? ""),
    video_codec: typeof video?.codec_name === "string" ? video.codec_name : null,
    audio_codec: typeof audio?.codec_name === "string" ? audio.codec_name : null,
    width: typeof video?.width === "number" ? video.width : null,
    height: typeof video?.height === "number" ? video.height : null,
    fps_numerator: numerator !== undefined && Number.isFinite(numerator) && numerator > 0 ? numerator : null,
    fps_denominator: denominator !== undefined && Number.isFinite(denominator) && denominator > 0 ? denominator : null,
    frames: Number.isSafeInteger(frames) && frames > 0 ? frames : null,
    duration_seconds: Number.isFinite(duration) && duration > 0 ? duration : null,
    video_streams: streams.filter((stream) => stream.codec_type === "video").length,
    audio_streams: streams.filter((stream) => stream.codec_type === "audio").length,
    other_streams: streams.filter((stream) => stream.codec_type !== "video" && stream.codec_type !== "audio").length,
  };
}

/** Whether two rational numbers are the same number. */
export function sameRational(aNumerator: number, aDenominator: number, bNumerator: number, bDenominator: number): boolean {
  if (aDenominator === 0 || bDenominator === 0) return false;
  return aNumerator * bDenominator === bNumerator * aDenominator;
}

/**
 * Run the quality control.
 *
 * The probe and the decode are separate runs on purpose: the probe is cheap and says
 * what the file claims to be, the decode is expensive and says whether it is true.
 * A failure in either is a block; the other checks still run, so that a report names
 * every problem rather than only the first one.
 */
export async function runQualityControl(input: QcInput): Promise<QcResult> {
  const items: QCItem[] = [];

  // 1. What the file says it is.
  const probeResult = await input.runner.run("ffprobe", [
    "-v", "error",
    // Only local files may be read: the media is a file in this Host's own staging
    // area, and a probe that could reach a URL would be a probe that could be told
    // what to say.
    "-protocol_whitelist", "file,pipe",
    "-count_frames",
    "-show_entries", "format=format_name,duration:stream=codec_type,codec_name,width,height,avg_frame_rate,r_frame_rate,nb_read_frames",
    "-of", "json",
    input.media_path,
  ], { timeout_ms: input.timeout_ms, signal: input.signal });

  const probeBytes = Buffer.from(probeResult.stdout, "utf8");
  const probe = probeResult.code === 0 ? parseProbe(probeResult.stdout) : null;
  const probeRef = refFor(packageRefId(input.delivery_id, PACKAGE_ROLES.ffprobe), probeBytes);

  if (probeResult.code !== 0 || probe === null) {
    items.push({
      id: "media_container",
      status: "block",
      reason: "the media could not be probed; it is not a file that can be described",
      evidence_ref: probeRef,
    });
  } else {
    const spec = input.render_spec;
    const containerOk = probe.container.split(",").includes("mp4");
    items.push({
      id: "media_container",
      status: containerOk ? "pass" : "block",
      reason: containerOk ? `the container is ${probe.container}` : `the container is ${probe.container}, not mp4`,
      evidence_ref: probeRef,
    });
    items.push({
      id: "media_video_codec",
      status: probe.video_codec === spec.video_codec ? "pass" : "block",
      reason: probe.video_codec === spec.video_codec
        ? `the video codec is ${spec.video_codec}`
        : `the video codec is ${String(probe.video_codec)}, not ${spec.video_codec}`,
      evidence_ref: probeRef,
    });
    items.push({
      id: "media_audio_codec",
      status: probe.audio_codec === spec.audio_codec ? "pass" : "block",
      reason: probe.audio_codec === spec.audio_codec
        ? `the audio codec is ${spec.audio_codec}`
        : `the audio codec is ${String(probe.audio_codec)}, not ${spec.audio_codec}`,
      evidence_ref: probeRef,
    });
    items.push({
      id: "media_dimensions",
      status: probe.width === spec.width && probe.height === spec.height ? "pass" : "block",
      reason: probe.width === spec.width && probe.height === spec.height
        ? `the picture is ${probe.width}x${probe.height}`
        : `the picture is ${String(probe.width)}x${String(probe.height)}, not ${spec.width}x${spec.height}`,
      evidence_ref: probeRef,
    });
    const sameRate = probe.fps_numerator !== null && probe.fps_denominator !== null
      && sameRational(probe.fps_numerator, probe.fps_denominator, spec.fps_numerator, spec.fps_denominator);
    items.push({
      id: "media_frame_rate",
      status: sameRate ? "pass" : "block",
      reason: sameRate
        ? `the frame rate is ${spec.fps_numerator}/${spec.fps_denominator}`
        : `the frame rate is ${String(probe.fps_numerator)}/${String(probe.fps_denominator)}, not ${spec.fps_numerator}/${spec.fps_denominator}`,
      evidence_ref: probeRef,
    });
    // The file has to hold the streams the spec names and nothing else: a file with an
    // extra stream is a file nobody described, and a file with two video streams is a
    // file whose picture depends on which one a player picks.
    const streamsOk = probe.video_streams === 1 && probe.audio_streams === 1 && probe.other_streams === 0;
    items.push({
      id: "media_streams",
      status: streamsOk ? "pass" : "block",
      reason: streamsOk
        ? "the file holds one video stream and one audio stream"
        : `the file holds ${probe.video_streams} video stream(s), ${probe.audio_streams} audio stream(s) and ${probe.other_streams} other stream(s)`,
      evidence_ref: probeRef,
    });
  }

  // 2. Whether the file is as long as the film is. A file that decodes and is shorter
  //    than the native document is a shortened film.
  const frameTolerance = 1;
  if (probe !== null) {
    const expectedFrames = input.expected_frames;
    if (expectedFrames === undefined) {
      items.push({
        id: "media_frames",
        status: probe.frames !== null && probe.frames > 0 ? "pass" : "block",
        reason: probe.frames !== null && probe.frames > 0
          ? `the file holds ${probe.frames} frame(s); the snapshot did not say how many it should hold`
          : "the file holds no readable frame",
        evidence_ref: probeRef,
      });
    } else {
      const framesOk = probe.frames !== null && Math.abs(probe.frames - expectedFrames) <= frameTolerance;
      items.push({
        id: "media_frames",
        status: framesOk ? "pass" : "block",
        reason: framesOk
          ? `the file holds ${String(probe.frames)} frame(s), as the snapshot's native document says`
          : `the file holds ${String(probe.frames)} frame(s) and the snapshot's native document says ${expectedFrames}`,
        evidence_ref: probeRef,
      });
    }
    const expectedDuration = input.expected_duration_seconds;
    if (expectedDuration !== undefined) {
      // One frame of slack: a duration and a frame count are two views of the same
      // thing, and they round differently.
      const slack = 1 / (input.render_spec.fps_numerator / input.render_spec.fps_denominator);
      const durationOk = probe.duration_seconds !== null && Math.abs(probe.duration_seconds - expectedDuration) <= slack;
      items.push({
        id: "media_duration",
        status: durationOk ? "pass" : "block",
        reason: durationOk
          ? `the film is ${probe.duration_seconds}s long, as the snapshot's native document says`
          : `the film is ${String(probe.duration_seconds)}s long and the snapshot's native document says ${expectedDuration}s`,
        evidence_ref: probeRef,
      });
    }
  }

  // 3. Whether the file is really what it says. `-xerror` makes the decoder fail on the
  //    first error, so a file that decodes with errors is a failure and not a warning.
  //    Every stream is mapped, because a decode that only looked at the video would
  //    pass a file whose audio is broken.
  const decodeResult: ToolResult = probeResult.group_settled === false || input.signal?.aborted
    ? { code: null, signal: null, stdout: "", stderr: "decode not started after an unsettled or cancelled probe", group_settled: true }
    : await input.runner.run("ffmpeg", [
    "-v", "error",
    "-nostdin",
    "-xerror",
    // One thread each: a decode that uses every core is not a bounded decode, and the
    // numbers a decode reports depend on how many threads it used.
    "-threads", "1",
    "-filter_threads", "1",
    "-filter_complex_threads", "1",
    // Only local files may be read.
    "-protocol_whitelist", "file,pipe",
    "-i", input.media_path,
    "-map", "0",
    "-f", "null",
    "-",
  ], { timeout_ms: input.timeout_ms, signal: input.signal });

  const decodeBytes = Buffer.from(`${decodeResult.stdout}${decodeResult.stderr}`, "utf8");
  const decodeRef = refFor(packageRefId(input.delivery_id, PACKAGE_ROLES.fullDecode), decodeBytes);
  const decodeErrorText = `${decodeResult.stderr}${decodeResult.stdout}`.trim();
  const decodeOk = decodeResult.code === 0 && decodeResult.group_settled !== false && decodeErrorText.length === 0;
  items.push({
    id: "media_full_decode",
    status: decodeOk ? "pass" : "block",
    reason: decodeOk
      ? "the whole file decodes"
      : `the full decode failed${decodeErrorText.length > 0 ? `: ${decodeErrorText.slice(0, 300)}` : ""}`,
    evidence_ref: decodeRef,
  });

  // 4. Whether the files that travel with the film are the files that were cleared,
  //    and whether the ones that were promised are there at all.
  const supplementProblems = input.supplements.filter((supplement) =>
    supplement.actual_sha256 === null
    || supplement.actual_sha256 !== supplement.sha256
    || supplement.actual_bytes !== supplement.bytes);
  const rolesPresent = new Set(input.supplements.map((supplement) => supplement.role));
  const missingRoles = input.required_supplements.filter((role) => !rolesPresent.has(role));
  const supplementReasons: string[] = [];
  if (supplementProblems.length > 0) {
    supplementReasons.push(`${supplementProblems.length} supplement(s) do not match the bytes they were cleared as: ${supplementProblems.map((supplement) => supplement.id).join(", ")}`);
  }
  if (missingRoles.length > 0) {
    supplementReasons.push(`the package is missing what was promised: ${missingRoles.join(", ")}`);
  }
  items.push({
    id: "supplements",
    status: supplementReasons.length === 0 ? "pass" : "block",
    reason: supplementReasons.length === 0
      ? `${input.supplements.length} supplement(s) match their digests and every promised one is there`
      : supplementReasons.join("; "),
    evidence_ref: null,
  });

  // 5. The cover. It is OPTIONAL: a delivery without a cover is an ordinary delivery
  //    and must not be blocked, and it must not be reported as a cover that passed
  //    either. So its absence is a `not_applicable` WITH a reason, and its presence is
  //    a fact about the bytes that really travel with the package.
  //
  //    The cover is recognised by the ROLE the snapshot gave it, not by a name of a
  //    file: a cover that is not in the package is not a cover, whatever it is called.
  const coverSupplement = input.supplements.find((supplement) => supplement.role === "cover");
  const coverMatches = coverSupplement !== undefined
    && coverSupplement.actual_sha256 !== null
    && coverSupplement.actual_sha256 === coverSupplement.sha256
    && coverSupplement.actual_bytes === coverSupplement.bytes;
  items.push({
    id: "cover",
    status: coverSupplement === undefined ? "not_applicable" : coverMatches ? "pass" : "block",
    reason: coverSupplement === undefined
      ? "this delivery carries no cover: the cover is optional, so its absence is not a defect"
      : coverMatches
        ? `the cover travels with the package as ${coverSupplement.id} (${coverSupplement.sha256})`
        : `the cover does not match the bytes it was cleared as: ${coverSupplement.id}`,
    evidence_ref: null,
  });

  return {
    items,
    blocked: items.some((item) => item.status === "block"),
    probe_bytes: probeBytes,
    decode_bytes: decodeBytes,
    probe,
    requires_reconciliation: probeResult.group_settled === false || decodeResult.group_settled === false,
  };
}
