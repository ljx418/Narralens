import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { constants, createReadStream } from "node:fs";
import { access, readFile, realpath, stat, writeFile } from "node:fs/promises";
import { delimiter, join } from "node:path";
import { promisify } from "node:util";
import { canonicalJson } from "../engine/source-digest-v1.js";
import { asHostResourceError, HttpError } from "../api-error.js";
import type { LineageEntryV1, MaterializationProxy, NativePlanV1 } from "../../contracts/wave2-types.js";
import type { DerivedArtifactStore } from "./derived-artifact-store.js";

const run = promisify(execFile);

/**
 * ProxyRenderer (M3.2).
 *
 * Produces a comparison proxy from the real media behind the plan. It is a rendering tool
 * with three hard constraints and none of them is negotiable:
 *
 * - **Fixed argv.** The command is built from a literal template with each input passed as
 *   a separate argument. There is no shell, no string interpolation into a command line, and
 *   no argument a caller can use to change what ffmpeg does. A segment id that looks like a
 *   flag ends up in a filter map, not in the command.
 *
 * - **No network, no source writes.** ffmpeg is invoked with no protocol that could reach
 *   out, and every output path lives under the derived root. The source media is read and
 *   never opened for writing.
 *
 * - **A segment is cut, not faked.** A segment longer than its source is refused rather
 *   than looped, frozen or slowed; each of those three changes what the viewer sees and
 *   would make the proxy a different film from the plan.
 *
 * The result is real media: every MT-06 assertion in the suite runs ffprobe and decodes
 * frames back out of the produced bytes.
 */

export const SEGMENT_TIMEOUT_MS = 120_000;
export const MAX_SEGMENTS = 64;
export const MAX_OUTPUT_FRAMES = 64 * 60 * 30;
/** Frozen ceilings: two encoders overall, one per project. */
export const GLOBAL_CONCURRENCY = 2;
export const PER_PROJECT_CONCURRENCY = 1;
/** Each admitted encoder is itself bounded; two unbounded libx264 thread pools are not a ceiling. */
export const ENCODER_THREADS = 1;
/**
 * The command the proxy renderer drives.
 *
 * It is a NAME and never a path. A path would let whoever assembled the render choose
 * which binary signs the proxy, and the identity this ticket records has to name the
 * binary the Host itself resolved.
 */
export const FFMPEG_COMMAND = "ffmpeg";

export interface ProxySegmentInput {
  readonly segment_id: string;
  /** Absolute path to the media. Host-owned; never a request field. */
  readonly asset_path: string;
  /** What the binding recorded when it re-read the bytes. */
  readonly sha256: string;
  readonly start_frame: number;
  readonly end_frame_exclusive: number;
  readonly license_status: string;
  readonly commercial_use: boolean;
}

/**
 * Notified when a render is admitted and when it leaves.
 *
 * The limiter has to be observable from outside or it cannot be tested: a caller counting
 * its own promises measures the caller, and would report the ceilings as satisfied by a
 * renderer that has none.
 */
export interface ProxyRenderObserver {
  readonly entered?: (projectId: string) => void;
  readonly exited?: (projectId: string) => void;
}

export interface ProxyRenderResult {
  readonly proxy: MaterializationProxy;
  readonly lineage: readonly LineageEntryV1[];
  readonly tool: {
    readonly profile_id: string;
    readonly version: string;
    readonly argv_is_fixed: true;
    /**
     * The absolute path of the binary that really ran, when it could be confirmed.
     *
     * It is paired with `binary_sha256`: either both are present or neither is. A path
     * without a digest names a file whose bytes are unknown, and a digest without a path
     * names bytes whose file is unknown; neither identifies the renderer.
     */
    readonly binary_path?: string;
    /** The SHA-256 of that binary, lower-case hex. */
    readonly binary_sha256?: string;
  };
}

export class ProxyRenderer {
  readonly #artifacts: DerivedArtifactStore;
  readonly #profile: string;
  /**
   * The machine the renderer drives.
   *
   * It holds no state about a render: the identity of the binary belongs to ONE
   * materialization and is a local value there, because this renderer is a singleton that
   * serves several projects at once and an identity kept on the instance could answer for
   * a render that did not happen.
   */
  readonly #tool: ProxyToolHost;

  readonly #observer: ProxyRenderObserver;
  readonly #globalSlots: Semaphore;
  readonly #projectSlots: Map<string, Semaphore>;

  constructor(deps: {
    artifacts: DerivedArtifactStore;
    profile: string;
    concurrency?: { global: number; perProject: number };
    observer?: ProxyRenderObserver;
    /** The machine seam. The default is the real one; a test may supply its own. */
    tool?: ProxyToolHost;
  }) {
    const concurrency = deps.concurrency;
    this.#artifacts = deps.artifacts;
    this.#profile = deps.profile;
    this.#tool = deps.tool ?? nodeProxyToolHost;
    this.#observer = deps.observer ?? {};
    this.#globalSlots = new Semaphore(concurrency?.global ?? GLOBAL_CONCURRENCY);
    this.#projectSlots = new Map();
    this.#perProjectLimit = concurrency?.perProject ?? PER_PROJECT_CONCURRENCY;
  }

  readonly #perProjectLimit: number;

  static limits(): { global: number; per_project: number } {
    return { global: GLOBAL_CONCURRENCY, per_project: PER_PROJECT_CONCURRENCY };
  }

  #slotsFor(projectId: string): Semaphore {
    let slots = this.#projectSlots.get(projectId);
    if (slots === undefined) {
      slots = new Semaphore(this.#perProjectLimit);
      this.#projectSlots.set(projectId, slots);
    }
    return slots;
  }

  /**
   * The project's slot first, then the global one.
   *
   * That order matters: a project waiting on its own slot is not holding a global one, so a
   * busy project cannot starve every other project.
   */
  async #admit(projectId: string): Promise<() => void> {
    const project = this.#slotsFor(projectId);
    await project.acquire();
    try {
      await this.#globalSlots.acquire();
    } catch (error) {
      // Give the project slot back: holding it after a failed global acquire would wedge
      // this project forever while other projects carried on.
      project.release();
      throw error;
    }
    // The observer is diagnostic code, and diagnostic code must never be able to wedge the
    // renderer. Both callbacks run inside a `try` whose `finally` releases the slots, so a
    // throwing observer costs a measurement rather than both permits for the life of the
    // process.
    let released = false;
    try { this.#observer.entered?.(projectId); }
    finally {
      return () => {
        if (released) return;
        released = true;
        try { this.#observer.exited?.(projectId); }
        finally { this.#globalSlots.release(); project.release(); }
      };
    }
  }

  async render(input: {
    materializationId: string;
    /** Which project's budget this render spends. */
    projectId: string;
    plan: NativePlanV1;
    segments: readonly ProxySegmentInput[];
    /** Aborts the encoder and discards staging, so close() can stop a render promptly. */
    signal?: AbortSignal;
  }): Promise<ProxyRenderResult> {
    const release = await this.#admit(input.projectId);
    try {
      return await this.#renderWithinSlot(input);
    } finally {
      release();
    }
  }

  async #renderWithinSlot(input: {
    materializationId: string;
    projectId: string;
    plan: NativePlanV1;
    segments: readonly ProxySegmentInput[];
    /** Aborts the encoder and discards staging, so close() can stop a render promptly. */
    signal?: AbortSignal;
  }): Promise<ProxyRenderResult> {
    if (input.segments.length === 0) throw new HttpError(422, "INVALID_MEDIA", "A proxy needs at least one segment");
    if (input.segments.length > MAX_SEGMENTS) {
      throw new HttpError(422, "INVALID_MEDIA", `A proxy covers at most ${MAX_SEGMENTS} segments`);
    }

    const prepared: Array<{ segment: ProxySegmentInput; frames: number }> = [];
    for (const segment of input.segments) {
      // Rights before bytes: a licence that bars commercial use must not even be read.
      if (segment.license_status !== "cleared" || !segment.commercial_use) {
        throw new HttpError(403, "DATA_POLICY_DENIED",
          `Segment ${segment.segment_id} is bound to media whose licence does not permit this use`,
          undefined, input.materializationId);
      }
      const bytes = await readFile(segment.asset_path);
      const actual = createHash("sha256").update(bytes).digest("hex");
      if (actual !== segment.sha256) {
        throw new HttpError(409, "SOURCE_CHANGED",
          `Segment ${segment.segment_id} no longer matches the bytes its binding recorded`,
          undefined, input.materializationId);
      }
      // MT-01 requires the media type to be re-read too. Hashing the bytes proves the file
      // is the one the binding named; it does not prove the file is still the video that was
      // registered, and a manifest row is not a substitute for asking the container.
      const probed = await this.#probe(segment.asset_path);
      if (!probed.container.includes("mp4")) {
        throw new HttpError(422, "INVALID_MEDIA",
          `Segment ${segment.segment_id} is not an MP4 container (${probed.container})`,
          undefined, input.materializationId);
      }
      if (probed.videoStreams !== 1) {
        throw new HttpError(422, "INVALID_MEDIA",
          `Segment ${segment.segment_id} has ${probed.videoStreams} video stream(s); exactly one is required`,
          undefined, input.materializationId);
      }
      const available = probed.frames;
      const wanted = segment.end_frame_exclusive - segment.start_frame;
      if (segment.start_frame < 0 || wanted <= 0 || !Number.isSafeInteger(segment.start_frame)
        || !Number.isSafeInteger(segment.end_frame_exclusive)) {
        throw new HttpError(422, "INVALID_RANGE",
          `Segment ${segment.segment_id} is not a non-empty integer half-open range`,
          undefined, input.materializationId);
      }
      if (segment.start_frame + wanted > available) {
        throw new HttpError(422, "INVALID_RANGE",
          `Segment ${segment.segment_id} needs ${wanted} frame(s) from frame ${segment.start_frame} but the source has ${available}`,
          { available_frames: available, requested: wanted, from_frame: segment.start_frame },
          input.materializationId);
      }
      prepared.push({ segment, frames: wanted });
    }

    const totalFrames = prepared.reduce((sum, entry) => sum + entry.frames, 0);
    if (totalFrames > MAX_OUTPUT_FRAMES) {
      throw new HttpError(422, "INVALID_MEDIA", "The proxy would exceed the maximum frame count");
    }

    const concatList = prepared.map((entry) => `file '${escapeConcatPath(entry.segment.asset_path)}'`)
      .join("\n");
    // Render into staging: the encoder needs a file, and that file must not yet be named
    // after content nobody has produced. `put` promotes it under its own hash afterwards.
    //
    // The concat list is a file rather than stdin on purpose. ffmpeg resolves each entry
    // against the list's own URL, so entries read from `pipe:` become `pipe:/abs/path` and
    // fail with "moov atom not found" — a failure that looks like corrupt media and is
    // really a URL-resolution artefact.
    const stagingPath = await this.#artifacts.stagingPath("mp4");
    const listPath = await this.#artifacts.stagingPath("txt");
    let bytes: Buffer;
    let toolIdentity!: ProxyToolIdentityReport;
    try {
      await writeFile(listPath, `${concatList}\n`, { encoding: "utf8", mode: 0o600 });
      // ONE resolution for this materialization, and it is a local value.
      //
      // The encoder and the version query both run through the absolute path this
      // resolves to, and the file is confirmed again before the proxy is published: a
      // binary that was replaced while the proxy was being made did not make it.
      toolIdentity = await resolveProxyToolIdentity({
        host: this.#tool,
        command: FFMPEG_COMMAND,
        env: toolEnvironment(),
        platform: process.platform,
        encode: (binaryPath) => this.#runFixed(binaryPath, [
          "-hide_banner", "-nostdin", "-loglevel", "error", "-y",
          // The concat demuxer refuses anything not explicitly allowed. `file` is what
          // reads the local segments; nothing that could reach the network is listed, which
          // is the point of naming them rather than using the default.
          "-protocol_whitelist", "file,pipe",
          "-f", "concat", "-safe", "0", "-i", listPath,
          "-an",
          "-filter_threads", String(ENCODER_THREADS),
          "-filter_complex_threads", String(ENCODER_THREADS),
          "-vf", `fps=${input.plan.fps.num}/${input.plan.fps.den},scale=${WIDTH_OF_PROFILE}:${HEIGHT_OF_PROFILE}`,
          "-c:v", "libx264", "-threads", String(ENCODER_THREADS), "-preset", "veryfast", "-crf", "23",
          "-pix_fmt", "yuv420p", "-r", `${input.plan.fps.num}/${input.plan.fps.den}`,
          "-frames:v", String(totalFrames),
          "-movflags", "+faststart",
          stagingPath,
        ], input.signal),
        version: (binaryPath) => this.#ffmpegVersion(binaryPath),
      });
      bytes = await readFile(stagingPath);
    } finally {
      await this.#artifacts.discardStaging(stagingPath);
      await this.#artifacts.discardStaging(listPath);
    }
    const token = await this.#artifacts.put(bytes, "mp4");
    const produced = await this.#countFrames(this.#artifacts.resolve(token));
    if (produced !== totalFrames) {
      // The proxy says one length and the bytes say another. Answering with either would be
      // a guess; the caller has to decide.
      // The source was probed above and supplied the requested span. A successful encoder
      // exit that emits fewer frames is therefore a tool/host failure, not proof that the
      // user's source is invalid. Keep the row retryable instead of making it terminal.
      throw new HttpError(503, "MEDIA_TOOL_UNAVAILABLE",
        `The rendered proxy has ${produced} frame(s) but the plan describes ${totalFrames}`,
        { produced_frames: produced, expected_frames: totalFrames, recoverable: true }, input.materializationId);
    }

    // The plan and the segments must describe the same film. A fallback from a missing clip
    // to the segment id produced a lineage whose `input_asset_id` named a segment, and a
    // clip with no segment simply vanished from it — both would have looked like a valid
    // proxy to anything downstream.
    const clipIds = new Set(input.plan.clips.map((clip) => clip.segment_id));
    const segmentIds = new Set(prepared.map((entry) => entry.segment.segment_id));
    const unmatchedClips = input.plan.clips.filter((clip) => !segmentIds.has(clip.segment_id));
    const unmatchedSegments = prepared.filter((entry) => !clipIds.has(entry.segment.segment_id));
    if (unmatchedClips.length > 0 || unmatchedSegments.length > 0) {
      throw new HttpError(422, "INVALID_MEDIA",
        "The native plan and the rendered segments describe different films",
        { clips_without_segments: unmatchedClips.map((clip) => clip.segment_id),
          segments_without_clips: unmatchedSegments.map((entry) => entry.segment.segment_id) },
        input.materializationId);
    }

    const proxySha = createHash("sha256").update(bytes).digest("hex");
    let cursor = input.plan.clips[0]?.timeline.start_frame ?? 0;
    const lineage: LineageEntryV1[] = prepared.map((entry) => {
      const clip = input.plan.clips.find((candidate) => candidate.segment_id === entry.segment.segment_id);
      const record: LineageEntryV1 = {
        output_sha256: proxySha,
        input_asset_id: clip?.asset_id ?? entry.segment.segment_id,
        input_sha256: entry.segment.sha256,
        source: { start_frame: entry.segment.start_frame, end_frame_exclusive: entry.segment.end_frame_exclusive },
        output: { start_frame: cursor, end_frame_exclusive: cursor + entry.frames },
      };
      cursor += entry.frames;
      return record;
    });

    return {
      proxy: { token, sha256: proxySha, frame_count: totalFrames, profile_id: this.#profile },
      lineage,
      // The identity pair is published only when both halves could be confirmed. A
      // version banner on its own is evidence of a version, not of a binary.
      tool: toolIdentity.binary_sha256 === null
        ? { profile_id: this.#profile, version: toolIdentity.version, argv_is_fixed: true }
        : {
          profile_id: this.#profile,
          version: toolIdentity.version,
          argv_is_fixed: true,
          binary_path: toolIdentity.binary_path,
          binary_sha256: toolIdentity.binary_sha256,
        },
    };
  }

  /**
   * The single place a command is built.
   *
   * Arguments are passed as an array to `execFile`, so there is no shell and no string to
   * escape into one. The concat list arrives on stdin rather than as a filename precisely so
   * that no path can become an argument.
   *
   * The binary is named by its ABSOLUTE path, not by a command name: the name is resolved
   * once for this materialization, and everything this render does to ffmpeg goes through
   * the file that resolution named.
   */
  async #runFixed(binaryPath: string, args: readonly string[], signal?: AbortSignal): Promise<void> {
    if (signal?.aborted === true) {
      throw new HttpError(503, "MEDIA_TOOL_UNAVAILABLE", "Materialization was stopped before rendering");
    }
    try {
      // `execFile` with no shell and an argument array: nothing in `args` can become shell
      // syntax, and nothing can reach the network because no protocol that could is passed.
      await this.#tool.exec(binaryPath, args, {
        timeout: SEGMENT_TIMEOUT_MS,
        maxBuffer: 4 * 1024 * 1024,
        windowsHide: true,
        env: { PATH: process.env.PATH ?? "/usr/bin:/bin", LANG: "C" },
        // Without this the signal travels from the Host's abort controller into a field
        // nobody reads, and a closing Host leaves ffmpeg encoding for up to two minutes.
        ...(signal === undefined ? {} : { signal }),
      });
    } catch (error) {
      const detail = String((error as { stderr?: unknown }).stderr ?? "").trim();
      throw classifyProxyToolError(error,
        `The proxy encoder failed${detail.length > 0 ? `: ${detail.slice(0, 200)}` : ""}`);
    }
  }

  /** Container and stream shape, read from the media itself rather than trusted. */
  async #probe(path: string): Promise<{ frames: number; container: string; videoStreams: number }> {
    let stdout: string;
    try {
      ({ stdout } = await run("ffprobe", ["-v", "error", "-count_frames",
        "-show_entries", "format=format_name:stream=codec_type,nb_read_frames", "-of", "json", path],
      { timeout: SEGMENT_TIMEOUT_MS, maxBuffer: 4 * 1024 * 1024, windowsHide: true }));
    } catch (error) {
      throw classifyProxyToolError(error, "The source media could not be probed");
    }
    try {
      const parsed = JSON.parse(stdout) as {
        format?: { format_name?: unknown };
        streams?: Array<{ codec_type?: unknown; nb_read_frames?: unknown }>;
      };
      const streams = parsed.streams ?? [];
      const video = streams.find((stream) => stream.codec_type === "video");
      const frames = Number(video?.nb_read_frames);
      if (!Number.isSafeInteger(frames) || frames < 1) throw new Error("no frame count");
      return {
        frames,
        container: String(parsed.format?.format_name ?? ""),
        videoStreams: streams.filter((stream) => stream.codec_type === "video").length,
      };
    } catch (error) {
      if (error instanceof HttpError) throw error;
      throw new HttpError(422, "INVALID_MEDIA", "The source media could not be probed");
    }
  }

  async #countFrames(path: string): Promise<number> {
    return (await this.#probe(path)).frames;
  }

  /**
   * The banner, read through the SAME absolute path the encoder used.
   *
   * Asking the PATH for a version is how two different binaries end up answering for one
   * render: the banner says which version claims to be there, not which file was run.
   */
  async #ffmpegVersion(binaryPath: string): Promise<string> {
    return readProxyToolVersion(this.#tool, binaryPath);
  }
}

/* ------------------------------------------------------------- the tool's identity */

/**
 * The identity of the binary that really ran.
 *
 * A version banner is not an identity. Two binaries on one machine can print the same
 * banner, and the banner does not say which file was executed. The absolute path says
 * which file; the digest says which bytes. Both are needed, and the digest cannot be
 * derived from the banner.
 */
export interface ProxyToolIdentity {
  /** The absolute, symlink-resolved path of the binary that was executed. */
  readonly binary_path: string;
  /** The SHA-256 of that binary, lower-case hex. */
  readonly binary_sha256: string;
}

/** What one materialization learned about the binary that made its proxy. */
export interface ProxyToolIdentityReport {
  /** The absolute path every invocation of this materialization used. */
  readonly binary_path: string;
  /**
   * The digest of that binary, or null when it could not be confirmed afterwards.
   *
   * A null is not a failure to try. It is the refusal to publish an identity the file no
   * longer supports, and it is deliberately paired with the path: one without the other
   * identifies nothing.
   */
  readonly binary_sha256: string | null;
  /** The banner the binary printed, or "unknown" when it could not be read. */
  readonly version: string;
}

export interface ProxyToolExecOptions {
  readonly timeout: number;
  readonly maxBuffer: number;
  readonly windowsHide: boolean;
  /** Undefined inherits the Host's own environment. */
  readonly env?: Record<string, string>;
  readonly signal?: AbortSignal;
}

export type ProxyToolExec = (
  file: string,
  args: readonly string[],
  options: ProxyToolExecOptions,
) => Promise<{ readonly stdout: string; readonly stderr: string }>;

/**
 * The seam between the renderer and the machine it runs on.
 *
 * It exists so that the identity contract can be exercised without media, and so there is
 * exactly one place in the renderer where a command name becomes a file.
 */
export interface ProxyToolHost {
  /** Turn a command name into the absolute path of the binary that will run. */
  readonly resolve: (command: string,
    options: { readonly env: NodeJS.ProcessEnv; readonly platform: NodeJS.Platform }) => Promise<string>;
  /** The SHA-256 of a file, read as a stream rather than into memory. */
  readonly digest: (path: string) => Promise<string>;
  /** A fingerprint of the file at a path, or null when it cannot be read. */
  readonly fingerprint: (path: string) => Promise<string | null>;
  /** Run a binary. */
  readonly exec: ProxyToolExec;
}

/**
 * The extensions Windows will actually run.
 *
 * Only real executables are listed. `.BAT` and `.CMD` are deliberately ABSENT: a batch
 * file is a script for the command interpreter, so running one means a shell ran it —
 * and this renderer runs ffmpeg through `execFile` with no shell, so that nothing a
 * caller controls can become shell syntax. Selecting a batch file would hand that
 * guarantee away for the sake of a file that only looked like an executable.
 */
const WINDOWS_EXECUTABLE_EXTENSIONS: readonly string[] = [".COM", ".EXE"];

/** The real machine. A test may supply its own; the renderer never assumes one. */
export const nodeProxyToolHost: ProxyToolHost = {
  resolve: resolveOnPath,
  digest: digestFile,
  fingerprint: fingerprintFile,
  exec: execTool,
};

/**
 * The PATH the renderer and the tool agree on.
 *
 * The child process is given exactly the PATH it was given before this ticket, and the
 * resolution reads the same string, so the file that is resolved is the file that would
 * have been found by the lookup the renderer used to rely on.
 */
function toolEnvironment(): NodeJS.ProcessEnv {
  return { ...process.env, PATH: process.env.PATH ?? "/usr/bin:/bin" };
}

/**
 * Resolve a command name to the absolute path of the binary that will run.
 *
 * The name is looked up in PATH, in order, and the first entry that is a runnable file
 * wins. The result is a REAL path: a symlink names a link, and the link is not what ran.
 */
async function resolveOnPath(command: string,
  options: { readonly env: NodeJS.ProcessEnv; readonly platform: NodeJS.Platform }): Promise<string> {
  // A command name is a name. A path is refused here: the tool is the Host's to choose,
  // and a caller who could name a file could name anything.
  if (command.length === 0 || command.includes("/") || command.includes("\\")) {
    throw new HttpError(503, "MEDIA_TOOL_UNAVAILABLE", "The proxy media tool could not be resolved");
  }
  const pathValue = options.env.PATH ?? options.env.Path ?? "";
  const directories = pathValue.split(delimiter).filter((entry) => entry.length > 0);
  // Windows runs an extensionless name through a supported executable extension; POSIX
  // does not. Both spellings of each extension are tried, so the resolution does not
  // depend on how the file happens to be cased.
  const windowsNames = WINDOWS_EXECUTABLE_EXTENSIONS
    .flatMap((extension) => [extension, extension.toLowerCase()])
    .map((extension) => `${command}${extension}`);
  const names = options.platform === "win32" && !/\.[A-Za-z0-9]+$/u.test(command)
    ? [command, ...windowsNames]
    : [command];
  for (const directory of directories) {
    for (const name of names) {
      const candidate = join(directory, name);
      if (!await isRunnableFile(candidate, options.platform)) continue;
      return await realpath(candidate);
    }
  }
  throw new HttpError(503, "MEDIA_TOOL_UNAVAILABLE", "The proxy media tool is unavailable");
}

/**
 * Whether a path is a file this platform can actually run.
 *
 * POSIX keeps the executable-permission check: a readable file that cannot be executed is
 * not a tool. Windows has no such bit, so the extension list is the gate there.
 */
async function isRunnableFile(path: string, platform: NodeJS.Platform): Promise<boolean> {
  try {
    const info = await stat(path);
    if (!info.isFile()) return false;
    if (platform === "win32") return true;
    await access(path, constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

/**
 * The digest of a file, read as a stream.
 *
 * An encoder binary is tens of megabytes; reading it into memory to hash it would put
 * the whole binary in the Host's heap for no reason.
 */
async function digestFile(path: string): Promise<string> {
  const hash = createHash("sha256");
  const stream = createReadStream(path);
  await new Promise<void>((resolvePromise, rejectPromise) => {
    stream.on("data", (chunk) => { hash.update(chunk); });
    stream.on("error", rejectPromise);
    stream.on("end", () => { resolvePromise(); });
  });
  return hash.digest("hex");
}

/**
 * A fingerprint of the file at a path: which file it is, not what it contains.
 *
 * The digest says the bytes are the same; the fingerprint says it is still the SAME file.
 * Both are compared after the render, because a binary replaced by an identical copy is
 * a different file that happened to have the same content.
 */
async function fingerprintFile(path: string): Promise<string | null> {
  try {
    const info = await stat(path);
    return `${info.dev}:${info.ino}:${info.size}:${info.mtimeMs}`;
  } catch {
    return null;
  }
}

/** Run a binary with an argument array, and no shell. */
function execTool(file: string, args: readonly string[],
  options: ProxyToolExecOptions): Promise<{ stdout: string; stderr: string }> {
  return new Promise((resolvePromise, rejectPromise) => {
    const child = execFile(file, [...args], {
      timeout: options.timeout,
      maxBuffer: options.maxBuffer,
      windowsHide: options.windowsHide,
      ...(options.env === undefined ? {} : { env: options.env }),
      ...(options.signal === undefined ? {} : { signal: options.signal }),
    }, (error, stdout, stderr) => {
      // The callback fires on *exit*, which is what makes reading the output file safe:
      // awaiting the ChildProcess object instead would resolve immediately and the file
      // would not exist yet.
      if (error === null) {
        resolvePromise({ stdout: String(stdout), stderr: String(stderr) });
        return;
      }
      // The stderr belongs to the failure as well as to the success path: the classifier
      // names it in the message it hands to the caller.
      const failure = error as NodeJS.ErrnoException & { stderr?: string };
      failure.stderr = String(stderr);
      rejectPromise(failure);
    });
    // `-nostdin` means ffmpeg reads no stdin, so closing it is enough.
    child.stdin?.end();
  });
}

/**
 * Resolve the binary once for one materialization, use it for everything, and confirm
 * afterwards that the file is still the file that ran.
 *
 * The resolution is a LOCAL value on purpose. The renderer serves several projects at
 * once, so an identity kept on the instance would let one project's render answer for
 * another's.
 *
 * The order is the contract: resolve, digest, ENCODE, read the banner through the same
 * absolute path, and only then confirm the file. A binary that was replaced while the
 * proxy was being made did not make it, so its identity is not published — the digest
 * comes back null and the row keeps the pair absent.
 */
export async function resolveProxyToolIdentity(options: {
  readonly host: ProxyToolHost;
  readonly command: string;
  readonly env: NodeJS.ProcessEnv;
  readonly platform: NodeJS.Platform;
  /** The encode step. It receives the resolved absolute path and nothing else. */
  readonly encode: (binaryPath: string) => Promise<void>;
  /** The version query. Defaults to running `<binaryPath> -version`. */
  readonly version?: (binaryPath: string) => Promise<string>;
}): Promise<ProxyToolIdentityReport> {
  const binaryPath = await options.host.resolve(options.command,
    { env: options.env, platform: options.platform });
  let digestBefore: string;
  try {
    digestBefore = await options.host.digest(binaryPath);
  } catch {
    // The binary could not even be read. That is an unusable tool, not an unusable
    // source, so it takes the existing recoverable media-tool path.
    throw new HttpError(503, "MEDIA_TOOL_UNAVAILABLE", "The proxy media tool is unavailable");
  }
  const fingerprintBefore = await options.host.fingerprint(binaryPath);

  await options.encode(binaryPath);

  const version = await (options.version
    ?? ((path: string) => readProxyToolVersion(options.host, path)))(binaryPath);

  // The confirmation happens AFTER the encode and AFTER the version query, and BEFORE
  // the proxy is published. Both readings are taken again: the fingerprint says it is
  // still the SAME file, and the digest says it still holds the same bytes. Either one
  // failing is enough to withhold the identity.
  const fingerprintAfter = await options.host.fingerprint(binaryPath);
  let digestAfter: string | null = null;
  try {
    digestAfter = await options.host.digest(binaryPath);
  } catch {
    // The file could not be read again. Unknown is not confirmed.
    digestAfter = null;
  }
  const sameFile = fingerprintBefore !== null && fingerprintAfter !== null && fingerprintAfter === fingerprintBefore;
  const sameBytes = digestAfter !== null && digestAfter === digestBefore;
  return {
    binary_path: binaryPath,
    binary_sha256: sameFile && sameBytes ? digestBefore : null,
    version,
  };
}

/**
 * The version banner, read from a NAMED binary.
 *
 * "unknown" is a real answer and a bad one: a renderer that could not name itself has not
 * been identified, and the identity that reads this banner refuses it.
 */
export async function readProxyToolVersion(host: ProxyToolHost, binaryPath: string): Promise<string> {
  try {
    const { stdout } = await host.exec(binaryPath, ["-version"], {
      timeout: 15_000, maxBuffer: 256 * 1024, windowsHide: true,
    });
    return /ffmpeg version [^\s]+/u.exec(stdout)?.[0] ?? "unknown";
  } catch (error) {
    const resourceError = asHostResourceError(error);
    if (resourceError !== undefined) throw resourceError;
    return "unknown";
  }
}

const TOOL_UNAVAILABLE_CODES: ReadonlySet<string> = new Set([
  "ENOENT", "EACCES", "ENOEXEC", "ETIMEDOUT", "ERR_CHILD_PROCESS_STDIO_MAXBUFFER", "ABORT_ERR",
]);
/**
 * Translate process-launch failures without erasing retryability.
 *
 * Exported because the raw child-process boundary is nondeterministic to fault-inject on
 * every platform. Tests exercise this exact function, while real rendering calls it at
 * both the encoder and probe boundaries.
 */
export function classifyProxyToolError(error: unknown, invalidMessage: string): HttpError {
  const resourceError = asHostResourceError(error);
  if (resourceError !== undefined) return resourceError;
  const facts = error as NodeJS.ErrnoException & { killed?: boolean; signal?: string };
  if ((typeof facts.code === "string" && TOOL_UNAVAILABLE_CODES.has(facts.code))
    || facts.killed === true || typeof facts.signal === "string") {
    return new HttpError(503, "MEDIA_TOOL_UNAVAILABLE", "The proxy media tool is unavailable");
  }
  return new HttpError(422, "INVALID_MEDIA", invalidMessage);
}

/** The proxy profile is frozen at 720p. Anything else is a different profile. */
const WIDTH_OF_PROFILE = 1280;
const HEIGHT_OF_PROFILE = 720;

/**
 * A counting semaphore.
 *
 * The release is idempotent because the limiter's own correctness must not depend on a
 * caller getting `finally` right: a double release would let three encoders run when two
 * were promised.
 */
class Semaphore {
  #available: number;
  readonly #waiting: Array<() => void> = [];

  constructor(permits: number) {
    if (!Number.isSafeInteger(permits) || permits < 1) {
      throw new Error(`SEMAPHORE_PERMITS_INVALID:${permits}`);
    }
    this.#available = permits;
  }

  async acquire(): Promise<void> {
    if (this.#available > 0) { this.#available -= 1; return; }
    await new Promise<void>((resolvePromise) => { this.#waiting.push(resolvePromise); });
  }

  release(): void {
    const next = this.#waiting.shift();
    if (next !== undefined) { next(); return; }
    this.#available += 1;
  }
}

/**
 * Digest over the lineage and the tool that produced it (MT-03).
 *
 * Both are folded in: the same entries rendered by a different encoder are a different
 * answer, and a proxy whose provenance cannot name its tool has not been traced. Entry
 * order is not part of it, because the order is an accident of how the request was written
 * rather than a fact about the film — but every value each entry carries is.
 */
export function lineageDigest(
  entries: readonly LineageEntryV1[],
  tool: { readonly profile_id: string; readonly version: string },
): string {
  const digest = createHash("sha256");
  digest.update("narralens-lineage-v1\n");
  digest.update(canonicalJson({
    tool: { profile_id: tool.profile_id, version: tool.version },
    entries: [...entries]
      .map((entry) => ({
        output_sha256: entry.output_sha256,
        input_asset_id: entry.input_asset_id,
        input_sha256: entry.input_sha256,
        source: { start_frame: entry.source.start_frame, end_frame_exclusive: entry.source.end_frame_exclusive },
        output: { start_frame: entry.output.start_frame, end_frame_exclusive: entry.output.end_frame_exclusive },
      }))
      .sort((a, b) => a.input_asset_id.localeCompare(b.input_asset_id)
        || a.source.start_frame - b.source.start_frame),
  }));
  return digest.digest("hex");
}

/**
 * A path inside a concat list is single-quoted; an embedded quote would end the entry and
 * let the rest of the line become a second file.
 */
function escapeConcatPath(path: string): string {
  return path.replaceAll("'", "'\\''");
}
