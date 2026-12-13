import { spawn, type ChildProcess } from "node:child_process";
import { readFile, rm, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { Writable } from "node:stream";
import { renderWorkerPath } from "./upstream-pin.js";
import { FIXED_RENDER_OPTIONS } from "./render-profile.js";
import {
  observeCacheProcessGroup,
  observeCacheProcessIdentity,
  type CacheGroupObservation,
  type CacheProcessObservation,
} from "../../adapters/openfilm/cache-process-supervisor.js";
import {
  signalPinnedProcess,
  type PinnedSignalOutcome,
  type PinnedSignalTarget,
} from "./pinned-signal.js";

/** The preloaded gate that holds a spawned renderer until its job permits it to start. */
const START_PERMIT_URL = new URL("./render-start-permit.cjs", import.meta.url);

/** The absolute path of the start permit that is preloaded into the renderer worker. */
export function renderStartPermitPath(): string {
  return fileURLToPath(START_PERMIT_URL);
}

/** How long the durable binding may take before the renderer is refused and stopped. */
export const START_PERMIT_TIMEOUT_MS = 30_000;

/**
 * The native renderer.
 *
 * The renderer is a child process. That is not a detail of the implementation — it is
 * what makes a cancelled render honest:
 *
 * - The upstream renderer spawns ffmpeg and Chromium. When a render is cancelled, the
 *   whole tree has to stop, and the only way to stop a tree is to signal the group it
 *   belongs to. The child is therefore started in its own process group, and cancelling
 *   signals the group, not just the worker.
 * - A settled result requires both child exit and process-group disappearance. If those
 *   cannot be confirmed within the shutdown deadline, the result requires reconciliation;
 *   MAIN keeps the claim and no late artifact can be adopted.
 * - The argument vector is fixed: the preloaded start permit, the worker path and two
 *   file paths. Everything else travels in a request file that the worker validates.
 *   There is no shell, so nothing in a path can become shell syntax.
 * - A spawned renderer starts NOTHING before it is bound to its job: the preloaded gate
 *   blocks the worker on a private permit pipe, and the Host writes that permit only
 *   after the durable binding succeeded. A refused, failed or orphaned renderer exits
 *   without ever evaluating the worker's own body.
 */

/** A failure of the native render. */
export class NativeRenderError extends Error {
  /**
   * Whether the renderer's process group was seen to end.
   *
   * It is false when the group might still be running: the renderer is gone, but the
   * ffmpeg or the browser it started may not be. Nothing may be adopted and no attempt
   * may be given up while that is true.
   */
  constructor(
    readonly code: string,
    message: string,
    readonly retryable: boolean = false,
    readonly group_settled: boolean = true,
  ) {
    super(message);
    this.name = "NativeRenderError";
  }
}

/** The render was cancelled. */
export class NativeRenderCancelled extends NativeRenderError {
  /**
   * True when the whole process group was seen to end.
   *
   * The worker closing is not the same as its ffmpeg and Chromium children being gone,
   * and only the second means that nothing can still write. When it is false, MAIN has
   * to record a reconciling fact and keep the attempt claimed.
   */
  constructor(message: string, groupSettled: boolean) {
    super("RENDER_CANCELLED", message, true, groupSettled);
    this.name = "NativeRenderCancelled";
  }
}

/** What to render. */
export interface NativeRenderRequest {
  /** The copied film's folder. It holds the film's entry document. */
  readonly project_root: string;
  readonly native_entry: string;
  /** Verified source frame count; required for native planned subtitle burn at A's 30fps. */
  readonly frame_count?: number;
  /** Where the renderer writes the film. It has to end in `.mp4`. */
  readonly out_path: string;
  /** The attempt's own staging directory. The film and the output are inside it. */
  readonly staging_root: string;
  readonly upstream_root: string;
  readonly width: number;
  readonly height: number;
  readonly fps: number;
  readonly timeout_ms: number;
  readonly signal: AbortSignal | undefined;
}

/**
 * One tool that really produced a render.
 *
 * The path is absolute and the digest is of that file's bytes. A name alone is not an
 * identity: two binaries can report the same version banner, so the bytes are what
 * make this one particular file.
 */
export interface NativeRenderToolIdentity {
  readonly tool: string;
  readonly binary_path: string;
  readonly binary_sha256: string;
}

/** The identity of the tools a render really launched. */
export interface NativeRenderRendererIdentity {
  readonly tools: readonly NativeRenderToolIdentity[];
}

/** What the renderer produced. */
export interface NativeRenderResult {
  readonly out_path: string;
  readonly lines: readonly string[];
  readonly elapsed_ms: number;
  /**
   * The tools that really produced this render, when the worker could establish them.
   *
   * It is OPTIONAL, and its absence is a fact rather than a failure: a render that was
   * served from the checkpoint cache launched no browser, and a launch whose binary
   * could not be identified is not guessed at. Nothing is filled in from an install
   * tree, a version banner or a cache key.
   */
  readonly renderer_identity?: NativeRenderRendererIdentity;
}

const TOOL_IDENTITY_HASH = /^[a-f0-9]{64}$/;

/** Whether a path is absolute, in the sense the render identity requires. */
function isAbsoluteToolPath(value: string): boolean {
  return value.startsWith("/") || value.startsWith("\\\\") || /^[A-Za-z]:[\\/]/u.test(value);
}

/**
 * The tool identities a worker reported, or null when what it reported is not usable.
 *
 * The whole list is refused when one entry is malformed: a partially readable identity
 * is not an identity, and the honest answer is that this render's tools are unknown.
 */
export function parseNativeRenderTools(value: unknown): NativeRenderToolIdentity[] | null {
  if (!Array.isArray(value)) return null;
  const tools: NativeRenderToolIdentity[] = [];
  for (const entry of value) {
    if (entry === null || typeof entry !== "object") return null;
    const tool = entry as Record<string, unknown>;
    if (typeof tool.tool !== "string" || tool.tool.length === 0) return null;
    if (typeof tool.binary_path !== "string" || !isAbsoluteToolPath(tool.binary_path)) return null;
    if (typeof tool.binary_sha256 !== "string" || !TOOL_IDENTITY_HASH.test(tool.binary_sha256)) return null;
    tools.push({ tool: tool.tool, binary_path: tool.binary_path, binary_sha256: tool.binary_sha256 });
  }
  return tools;
}

/**
 * The environment the worker gets.
 *
 * The list is an allowlist, not a denylist: an environment variable that is not named
 * here does not reach the worker. `NODE_OPTIONS` is deliberately absent — it can
 * inject code into a Node process, and the process that runs third-party bytes is the
 * last place to allow that.
 */
const ENVIRONMENT_ALLOWLIST = [
  "PATH",
  "HOME",
  "TMPDIR",
  "TEMP",
  "TMP",
  "LANG",
  "LC_ALL",
  "SYSTEMROOT",
  "USERPROFILE",
  "APPDATA",
  "LOCALAPPDATA",
  "XDG_CACHE_HOME",
  "XDG_RUNTIME_DIR",
  "PLAYWRIGHT_BROWSERS_PATH",
  "DISPLAY",
] as const;

export function workerEnvironment(source: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {};
  for (const name of ENVIRONMENT_ALLOWLIST) {
    const value = source[name];
    if (value !== undefined) env[name] = value;
  }
  // A browser is never downloaded here: the pinned checkout has the one it uses, and a
  // render that reached out to the network would not be reproducible.
  env.PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD = "1";
  return env;
}

/** How long a cancelled worker is given to stop before it is killed outright. */
export const CANCEL_GRACE_MS = 3_000;
/** How long the process group is watched for its end after the worker is gone. */
export const GROUP_SETTLE_TIMEOUT_MS = 15_000;
/** How much of the worker's own output is kept. */
export const MAX_LOG_BYTES = 64 * 1024;

/** Whether a process group still exists. A signal of zero only asks. */
export function groupExistsOfProcess(pid: number): boolean {
  try {
    process.kill(-pid, 0);
    return true;
  } catch (error) {
    // ESRCH means the group is gone; EPERM means it is there and this process may not
    // signal it, which is still "it exists".
    return (error as { code?: unknown }).code !== "ESRCH";
  }
}

export function signalProcessGroup(child: ChildProcess, signal: NodeJS.Signals): void {
  if (child.pid === undefined) return;
  try {
    // The negative pid is the process group the child leads.
    process.kill(-child.pid, signal);
  } catch {
    try { child.kill(signal); }
    catch { /* the process is already gone */ }
  }
}

/**
 * The kernel identity of one process, PINNED while that process was still ours.
 *
 * A number is not an identity: the same number may be given to somebody else the moment
 * the process it named is reaped, and a process group is named by a number too. So the
 * identity is read while the process is known to be the one this Host spawned, and every
 * later decision is made against the pinned epoch rather than against the number.
 */
export interface PinnedProcessIdentity {
  readonly pid: number;
  readonly pgid: number;
  readonly sid: number;
  readonly start_ticks: number;
}

/** How the kernel is asked about one process. The seam exists so a test can drive a fault. */
export type ProcessIdentityObserver = (pid: number) => CacheProcessObservation;

/** How the kernel is asked about one process group. The seam exists so a test can drive a fault. */
export type ProcessGroupObserver = (pgid: number) => CacheGroupObservation;

/**
 * Pin the identity of a process that was just spawned by this Host.
 *
 * `null` means the identity could not be read: a process this Host cannot describe is a
 * process whose group it may never signal.
 */
export function pinProcessIdentity(
  pid: number,
  observe: ProcessIdentityObserver = observeCacheProcessIdentity,
): PinnedProcessIdentity | null {
  if (!Number.isSafeInteger(pid) || pid < 1) return null;
  try {
    const observed = observe(pid);
    if (observed.presence !== "known" || observed.identity === null) return null;
    const { pgid, sid, start_ticks: startTicks } = observed.identity;
    if (!Number.isSafeInteger(pgid) || pgid < 1 || !Number.isSafeInteger(sid) || sid < 1
      || !Number.isSafeInteger(startTicks) || startTicks < 0) return null;
    return { pid, pgid, sid, start_ticks: startTicks };
  } catch {
    return null;
  }
}

/**
 * Every process this Host may signal for one pinned attempt.
 *
 * The pinned leader, plus the members of its group that are in its own session - and
 * ONLY while the kernel still reports the pinned leader as the leader of that group.
 * Once the leader is gone, the group NUMBER may already name somebody else's group, so
 * this Host signals nothing at all and only watches.
 *
 * The leader is verified TWICE, and that second verification is the point of this
 * function. Between the first verification and the enumeration of the group, the pinned
 * leader may end and its group number may be reused: the enumeration would then return
 * the real members of somebody else's group, and a handle opened for one of them would
 * correctly - and wrongly - deliver to it. So the batch of members is only accepted when
 * the kernel still names the exact pinned PID, start time, group and session AFTER the
 * enumeration. When it does not, NOTHING is returned: not the members, and not the
 * leader either. The attempt stays unsettled and the existing managed supervisor is
 * what cleans up.
 *
 * Each returned entry carries its OWN epoch, and every send is proven against that epoch
 * through a process descriptor: nothing here is a send to a group number.
 */
export function pinnedTargets(
  pin: PinnedProcessIdentity | null,
  deps: {
    readonly observe_identity?: ProcessIdentityObserver;
    readonly observe_group?: ProcessGroupObserver;
  } = {},
): PinnedSignalTarget[] {
  if (pin === null) return [];
  const observeIdentity = deps.observe_identity ?? observeCacheProcessIdentity;
  const observeGroup = deps.observe_group ?? observeCacheProcessGroup;

  const leaderIsStillPinned = (): boolean => {
    const leader = observeIdentity(pin.pid);
    return leader.presence === "known"
      && leader.identity !== null
      && leader.identity.start_ticks === pin.start_ticks
      && leader.identity.pgid === pin.pgid
      && leader.identity.sid === pin.sid;
  };

  if (!leaderIsStillPinned()) return [];
  const group = observeGroup(pin.pgid);
  // The enumeration is only worth anything if the group it read is still ours.
  if (!leaderIsStillPinned()) return [];

  const targets: PinnedSignalTarget[] = [{ pid: pin.pid, start_ticks: pin.start_ticks }];
  if (group.presence === "unknown") return targets;
  for (const member of group.members) {
    if (member.pid === pin.pid) continue;
    if (member.sid !== pin.sid) continue;
    targets.push({ pid: member.pid, start_ticks: member.start_ticks });
  }
  return targets;
}

/**
 * Signal every process of one pinned attempt, each through its own proven handle.
 *
 * Returns whether ANY signal was really delivered. A false answer is not a failure to
 * report: it is the safe default, and the caller keeps the result unsettled.
 *
 * Nothing is ever sent to a group number here. A member this Host cannot prove is left
 * alone and simply keeps the attempt unsettled.
 */
export function signalPinnedGroup(
  pin: PinnedProcessIdentity | null,
  signal: NodeJS.Signals,
  deps: {
    readonly observe_identity?: ProcessIdentityObserver;
    readonly observe_group?: ProcessGroupObserver;
    readonly send?: (target: PinnedSignalTarget, signal: NodeJS.Signals) => PinnedSignalOutcome;
  } = {},
): boolean {
  const send = deps.send ?? signalPinnedProcess;
  let sent = false;
  for (const target of pinnedTargets(pin, deps)) {
    if (send(target, signal) === "sent") sent = true;
  }
  return sent;
}

/**
 * Take the host's own paths out of a message.
 *
 * A renderer that fails says what it was doing, and what it was doing includes paths
 * on this machine. Those paths are useful in the Host's log and must not travel into
 * a reason that a client may read.
 */
export function redactRoots(text: string, roots: readonly string[]): string {
  let output = text;
  for (const root of roots) {
    if (typeof root !== "string" || root.length === 0) continue;
    output = output.split(resolve(root)).join("<root>");
  }
  return output.trim().slice(0, 500);
}

/**
 * What the render service needs from a renderer.
 *
 * The port exists so that the *orchestration* — the order of the checks, the fence, the
 * publish, the record — can be exercised without a browser. The renderer itself is
 * exercised by the pin probe and, in the real acceptance, by the real thing.
 */
export interface NativeRenderPort {
  render(request: NativeRenderRequest): Promise<NativeRenderResult>;
}

/** What the exit wait needs to know. */
export interface ChildExitOptions {
  readonly signal: AbortSignal | undefined;
  readonly timeout_ms: number;
  /** How long the process group is watched for its end. */
  readonly group_settle_timeout_ms?: number;
  /** Production uses CANCEL_GRACE_MS; a test may supply a shorter grace. */
  readonly cancel_grace_ms?: number;
  /** Whether a process group still exists. The seam exists for the tests. */
  readonly group_exists?: (pid: number) => boolean;
  /**
   * The identity that was pinned for this child while it was still ours.
   *
   * Without a pin, NOTHING is signalled: processes this Host cannot attribute to the one
   * it spawned are processes it may not touch, and the result stays unsettled.
   */
  readonly pinned?: PinnedProcessIdentity | null;
  /** How the pinned leader is re-read from the kernel. The seam exists for the tests. */
  readonly observe_identity?: ProcessIdentityObserver;
  /** How the pinned group is enumerated. The seam exists for the tests. */
  readonly observe_group?: ProcessGroupObserver;
  /** How one pinned process is signalled. The seam exists for the tests. */
  readonly send_signal?: (target: PinnedSignalTarget, signal: NodeJS.Signals) => PinnedSignalOutcome;
}

/** What came of waiting for a child. */
export interface ChildExitResult {
  readonly code: number | null;
  readonly signal: NodeJS.Signals | null;
  readonly timedOut: boolean;
  /**
   * False when the process group might still be running.
   *
   * The worker closing is not the same as its ffmpeg and Chromium children being gone,
   * and only the second means that nothing can still write.
   */
  readonly group_settled: boolean;
}

/**
 * Wait for a child to exit, and for its group to end.
 *
 * A cancellation stops the whole group, waits for the grace period, and then stops it
 * outright; the promise still waits for the process to be gone, because a cancel that
 * returns while the encoder is running is a cancel that lies. When the group cannot be
 * seen to end, the result says so: the caller has to keep the attempt claimed and let
 * MAIN record a reconciling fact.
 *
 * A signal is only ever sent while the group can still be PROVEN to be the group of the
 * process this Host spawned: the pinned identity is re-read from the kernel immediately
 * before every signal, and nothing is sent when that identity is gone, changed or
 * unreadable. Once the leader's `close` was observed the number may already belong to
 * somebody else, so from that moment the wait only OBSERVES - and a group that does not
 * end on its own stays unsettled for the managed supervisor to clean up. Re-reading the
 * kernel narrows the window between the observation and the signal; it does not make
 * them one atomic operation, and nothing here claims that it does.
 */
export async function awaitChildExit(child: ChildProcess, options: ChildExitOptions): Promise<ChildExitResult> {
  const groupExists = options.group_exists ?? groupExistsOfProcess;
  const pin = options.pinned ?? null;
  const groupSettleTimeout = options.group_settle_timeout_ms ?? GROUP_SETTLE_TIMEOUT_MS;
  const grace = options.cancel_grace_ms ?? CANCEL_GRACE_MS;
  for (const duration of [options.timeout_ms, grace, groupSettleTimeout]) {
    if (!Number.isFinite(duration) || duration < 0 || duration > 2_147_483_647) {
      throw new RangeError("Invalid renderer lifecycle deadline");
    }
  }

  return await new Promise<ChildExitResult>((resolvePromise) => {
    let finished = false;
    let closed = false;
    let stopping = false;
    let timedOut = false;
    let code: number | null = null;
    let closeSignal: NodeJS.Signals | null = null;
    let requestTimer: NodeJS.Timeout | undefined;
    let escalation: NodeJS.Timeout | undefined;
    let confirmation: NodeJS.Timeout | undefined;
    let poll: NodeJS.Timeout | undefined;

    const groupGone = (): boolean => {
      try { return child.pid === undefined || !groupExists(child.pid); }
      catch { return false; }
    };
    /**
     * Whether this exact moment may send a signal at all.
     *
     * It is false without a pin, and false once the leader's close was observed: after
     * the close this Host no longer owns a process it can prove it started, so it only
     * watches. Both are refusals, and a refusal is never reported as a failure - it is
     * kept as an unsettled result.
     *
     * The proof that a send is safe is NOT made here. It is made per process, inside the
     * send itself, through a handle that was opened before the identity was checked.
     */
    const maySend = (): boolean => {
      if (closed) return false;
      return pin !== null && child.pid !== undefined && child.pid === pin.pid;
    };
    const finish = (settled: boolean): void => {
      if (finished) return;
      finished = true;
      for (const timer of [requestTimer, escalation, confirmation, poll]) clearTimeout(timer);
      child.removeListener("close", onClose);
      child.removeListener("error", onError);
      options.signal?.removeEventListener("abort", onAbort);
      resolvePromise({ code, signal: closeSignal, timedOut, group_settled: settled });
    };
    const observe = (): void => {
      if (finished) return;
      // A successful signal or a missing group alone is insufficient: close must also
      // have been observed, including all child stdio. Unknown never becomes success.
      if (closed && groupGone()) { finish(true); return; }
      poll = setTimeout(observe, 10);
    };
    const send = (signal: NodeJS.Signals): void => {
      if (!maySend()) return;
      signalPinnedGroup(pin, signal, {
        ...(options.observe_identity === undefined ? {} : { observe_identity: options.observe_identity }),
        ...(options.observe_group === undefined ? {} : { observe_group: options.observe_group }),
        ...(options.send_signal === undefined ? {} : { send: options.send_signal }),
      });
    };
    const stop = (): void => {
      if (finished || stopping) return;
      stopping = true;
      clearTimeout(requestTimer);
      clearTimeout(confirmation);
      clearTimeout(poll);
      send("SIGTERM");
      if (finished) return;
      escalation = setTimeout(() => {
        send("SIGKILL");
        // Even a child that never emits close has a finite, explicitly unknown result.
        if (!finished) confirmation = setTimeout(() => finish(closed && groupGone()), groupSettleTimeout);
      }, grace);
      observe();
    };
    const onAbort = (): void => { stop(); };
    const onClose = (exitCode: number | null, signal: NodeJS.Signals | null): void => {
      closed = true;
      code = exitCode;
      closeSignal = signal;
      clearTimeout(requestTimer);
      if (groupGone()) { finish(true); return; }
      if (!stopping) {
        // The leader exited naturally; observe remaining descendants without sending
        // a delayed signal to a potentially reused process-group identity.
        confirmation = setTimeout(() => finish(groupGone()), groupSettleTimeout);
        observe();
      }
    };
    const onError = (): void => {
      if (child.pid === undefined) { closed = true; finish(true); }
      else stop();
    };
    child.once("close", onClose);
    child.once("error", onError);
    options.signal?.addEventListener("abort", onAbort, { once: true });
    requestTimer = setTimeout(() => { timedOut = true; stop(); }, options.timeout_ms);
    if (isAborted(options.signal)) stop();
  });
}

function isAborted(signal: AbortSignal | undefined): boolean {
  return signal?.aborted === true;
}

/** No worker response can override an unsettled process or a failed exit. */
export function requireSuccessfulRendererExit(exited: ChildExitResult): void {
  if (!exited.group_settled) {
    throw new NativeRenderError("RENDER_PROCESS_UNSETTLED", "the renderer process requires reconciliation", true, false);
  }
  if (exited.code !== 0 || exited.signal !== null) {
    throw new NativeRenderError("RENDER_EXIT_FAILED", "the renderer did not exit successfully", true);
  }
}

/**
 * Wait until the child's process group is seen to end.
 *
 * The worker spawns ffmpeg and Chromium, and they are in the same group. The worker
 * closing does not mean they are gone, so the group itself is asked: a signal of zero
 * does not disturb anything, it only says whether the group is still there.
 */
export async function awaitGroupEnd(
  child: ChildProcess,
  groupExists: (pid: number) => boolean = groupExistsOfProcess,
  timeoutMs: number = GROUP_SETTLE_TIMEOUT_MS,
): Promise<boolean> {
  const pid = child.pid;
  if (pid === undefined) return true;
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (!groupExists(pid)) return true;
    await new Promise((resolvePromise) => setTimeout(resolvePromise, 100));
  }
  return !groupExists(pid);
}

export class NativeRenderer implements NativeRenderPort {
  readonly #upstreamRoot: string;
  readonly #nodeBinary: string;
  readonly #checkpoint: {root:string;segment_frames:number}|undefined;
  /** Trusted local observer only; never part of a client render request or response. */
  readonly #onStderr: ((chunk: string) => void) | undefined;
  /**
   * The durable handshake for the process that was just spawned.
   *
   * The process itself waits: the preloaded gate holds it on the private permit pipe
   * until this handshake has really succeeded, so no media exists before the binding.
   * When it fails, times out, or the Host dies, the permit pipe closes, the worker body
   * never runs, the group is stopped and the result stays unsettled - an unbound
   * renderer can never be reported as an ordinary failure that a retry may follow.
   */
  readonly #onProcess: ((pid: number) => void | Promise<void>) | undefined;
  /** How long the renderer may wait for its binding before it is refused and stopped. */
  readonly #startPermitTimeoutMs: number;

  constructor(deps: { readonly upstream_root: string; readonly node_binary?: string; readonly checkpoint_root?: string; readonly checkpoint_segment_frames?:number; readonly on_stderr?: (chunk: string) => void; readonly on_process?: (pid: number) => void | Promise<void>; readonly start_permit_timeout_ms?: number }) {
    this.#upstreamRoot = resolve(deps.upstream_root);
    this.#nodeBinary = deps.node_binary ?? process.execPath;
    this.#onStderr = deps.on_stderr;
    this.#onProcess = deps.on_process;
    this.#startPermitTimeoutMs = deps.start_permit_timeout_ms ?? START_PERMIT_TIMEOUT_MS;
    this.#checkpoint=deps.checkpoint_root?{root:resolve(deps.checkpoint_root),segment_frames:deps.checkpoint_segment_frames??1800}:undefined;
  }

  /**
   * Render the film.
   *
   * The promise settles when the worker has exited, whatever the outcome. A failure of
   * the renderer is a reported error, not an exception that hides the state of the
   * process tree.
   */
  async render(request: NativeRenderRequest): Promise<NativeRenderResult> {
    // A request that is already cancelled never starts a renderer. Spawning one and
    // stopping it a moment later would leave a process tree behind for no reason.
    if (isAborted(request.signal)) {
      throw new NativeRenderCancelled("the render was cancelled before it started", true);
    }
    const stagingRoot = resolve(request.staging_root);
    const requestPath = resolve(stagingRoot, "render-request.json");
    const responsePath = resolve(stagingRoot, "render-response.json");
    const workerPath = renderWorkerPath();

    await writeFile(requestPath, `${JSON.stringify({
      kind: "narralens.native_render_request@1.0",
      upstream_root: this.#upstreamRoot,
      project_root: resolve(request.project_root),
      native_entry: request.native_entry,
      frame_count: request.frame_count ?? null,
      out_path: resolve(request.out_path),
      staging_root: stagingRoot,
      width: request.width,
      height: request.height,
      fps: request.fps,
      ...(this.#checkpoint?{checkpoint:this.#checkpoint}:{}),
      workers: FIXED_RENDER_OPTIONS.workers,
      samples: FIXED_RENDER_OPTIONS.samples,
      shutter: FIXED_RENDER_OPTIONS.shutter,
    })}\n`, { encoding: "utf8", mode: 0o600 });

    // The request file was written; the signal is asked again. A cancellation that
    // arrived while it was being written must not start a renderer.
    if (isAborted(request.signal)) {
      throw new NativeRenderCancelled("the render was cancelled before the renderer started", true);
    }

    const child = spawn(this.#nodeBinary, ["--require", renderStartPermitPath(), workerPath, requestPath, responsePath], {
      cwd: resolve(request.project_root),
      env: workerEnvironment(),
      detached: true,
      // stdout is ignored rather than piped: a pipe nobody reads fills up and stops the
      // child. stderr is read, because the upstream's errors arrive there. The fourth
      // descriptor is the private START PERMIT: the preloaded gate blocks the worker on
      // it, so no media exists before the process is bound to its job.
      stdio: ["ignore", "ignore", "pipe", "pipe"],
      windowsHide: true,
    });
    const permit = child.stdio[3] as Writable | null;
    // The child may close its end before the permit arrives - it does exactly that when
    // it refuses to start. A permit that cannot be delivered is a refusal, never an
    // unhandled stream error in the Host.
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
      // End of file is a refusal: the gate exits before the worker's own body runs.
      permit?.end();
    };

    // The identity of the process that was just spawned is pinned NOW, while it is
    // certainly the process this Host started. Every later signal is decided against
    // this epoch and never against the bare number.
    const spawnedPid = child.pid;
    const pinned = spawnedPid === undefined ? null : pinProcessIdentity(spawnedPid);

    // The worker's own output is bounded: a render that talks for an hour must not be
    // able to fill the Host's memory.
    let stderr = "";
    child.stderr?.on("data", (chunk: Buffer) => {
      if (stderr.length >= MAX_LOG_BYTES) return;
      const text = chunk.toString("utf8").slice(0, MAX_LOG_BYTES - stderr.length);
      stderr += text;
      // An observer cannot turn a render/cancellation into an uncaught exception.
      // Deliver no more than the same bounded diagnostic text already retained.
      try { this.#onStderr?.(text); } catch { /* diagnostics do not own the render lifecycle */ }
    });

    const onProcess = this.#onProcess;
    if (onProcess === undefined || spawnedPid === undefined) {
      grantStart();
    } else {
      let timer: NodeJS.Timeout | undefined;
      const outcome = await Promise.race([
        // A synchronous throw of the handshake is a failed binding, exactly like a
        // rejected promise: it must never escape as an unhandled render error.
        Promise.resolve().then(() => onProcess(spawnedPid)).then(() => "bound" as const, () => "unbound" as const),
        new Promise<"timeout">((settle) => {
          timer = setTimeout(() => settle("timeout"), this.#startPermitTimeoutMs);
        }),
      ]);
      if (timer !== undefined) clearTimeout(timer);
      if (outcome === "bound") {
        grantStart();
      } else {
        // The process could not be bound to the job that asked for it. Nothing may run
        // unbound: the permit is closed first, so the worker never starts its media, and
        // the whole group is then stopped. The stop is sent only while the group is
        // still provably the group of the process this Host spawned; when it is not, the
        // gate has already refused the start and the result simply stays unsettled. The
        // outcome says whether the end of the group could be confirmed, so an
        // unconfirmed stop still requires reconciliation.
        refuseStart();
        signalPinnedGroup(pinned, "SIGKILL");
        const stopped = await awaitChildExit(child, {
          signal: undefined,
          timeout_ms: GROUP_SETTLE_TIMEOUT_MS,
          group_settle_timeout_ms: GROUP_SETTLE_TIMEOUT_MS,
          pinned,
        });
        throw new NativeRenderError(
          "RENDER_PROCESS_UNBOUND",
          outcome === "timeout"
            ? "the renderer process could not be bound to its job in time"
            : "the renderer process could not be bound to its job",
          false,
          stopped.group_settled,
        );
      }
    }

    const exited = await awaitChildExit(child, { signal: request.signal, timeout_ms: request.timeout_ms, pinned });

    if (isAborted(request.signal)) {
      throw new NativeRenderCancelled("the render was cancelled", exited.group_settled);
    }
    if (exited.timedOut) {
      throw new NativeRenderError("RENDER_TIMEOUT", "the renderer did not finish in time", true, exited.group_settled);
    }
    // Never interpret a response from a still-live group or a signalled process.
    // A settled worker's deliberate nonzero rejection still carries its precise reason.
    if (!exited.group_settled || exited.signal !== null) requireSuccessfulRendererExit(exited);

    const response = await this.#readResponse(responsePath);
    if (response === null) {
      const detail = redactRoots(stderr, [stagingRoot, this.#upstreamRoot]);
      throw new NativeRenderError(
        "RENDER_NO_RESPONSE",
        `the renderer exited without an answer (exit ${String(exited.code)})${detail.length > 0 ? `: ${detail}` : ""}`,
        false,
        exited.group_settled,
      );
    }
    if (response.ok !== true) {
      const failure = typeof response.error === "object" && response.error !== null
        ? response.error as { readonly code?: unknown; readonly message?: unknown }
        : null;
      const code = typeof failure?.code === "string" ? failure.code : "RENDER_FAILED";
      const message = typeof failure?.message === "string" ? failure.message : "the renderer failed";
      throw new NativeRenderError(code, message, false, exited.group_settled);
    }
    // An ok envelope cannot turn a nonzero exit into a successful render.
    requireSuccessfulRendererExit(exited);
    // The tool identity is read only AFTER the exit has been verified: a render whose
    // process did not settle has no identity to give away, and a malformed report is
    // dropped rather than believed.
    const tools = parseNativeRenderTools(response.tools);
    return {
      out_path: resolve(request.out_path),
      lines: Array.isArray(response.lines) ? response.lines.filter((line): line is string => typeof line === "string") : [],
      elapsed_ms: typeof response.elapsed_ms === "number" ? response.elapsed_ms : 0,
      ...(tools !== null && tools.length > 0 ? { renderer_identity: { tools } } : {}),
    };
  }

  async #readResponse(path: string): Promise<Record<string, unknown> | null> {
    try {
      const raw = await readFile(path, "utf8");
      const parsed = JSON.parse(raw) as Record<string, unknown>;
      return typeof parsed === "object" && parsed !== null ? parsed : null;
    } catch {
      return null;
    }
  }
}

/** Remove the request and response files of a render. */
export async function discardRenderRequestFiles(stagingRoot: string): Promise<void> {
  const root = resolve(stagingRoot);
  for (const name of ["render-request.json", "render-response.json"]) {
    await rm(resolve(root, name), { force: true }).catch(() => undefined);
  }
}
