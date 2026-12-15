import childProcess from "node:child_process";
import { syncBuiltinESMExports } from "node:module";
import { basename, delimiter, dirname, join, resolve } from "node:path";
import { accessSync, closeSync, constants, openSync, readSync, realpathSync, statSync } from "node:fs";
import { createHash } from "node:crypto";

/** A worker-local policy; it never modifies the pinned upstream checkout. */
export function localMediaArgs(command, args) {
  const name = basename(String(command));
  if (name !== "ffmpeg" && name !== "ffprobe") return args;
  if (!Array.isArray(args) || args.some((arg) => typeof arg !== "string")) {
    throw new Error("Invalid native media argument vector");
  }
  if (name === "ffprobe") return ["-protocol_whitelist", "file,pipe,fd", "-threads", "1", ...args];
  const result = ["-filter_threads", "1", "-filter_complex_threads", "1"];
  for (const arg of args) {
    // fd is FFmpeg 7's local descriptor transport for stdin; no network protocol is added.
    // FFmpeg treats these as per-input options; each input needs its own policy,
    // including local playlists which could otherwise reference network URLs.
    if (arg === "-i") result.push("-protocol_whitelist", "file,pipe,fd", "-threads", "1");
    result.push(arg);
  }
  return result;
}

/* ===========================================================================
 * The identity of the tools a render REALLY launched.
 *
 * A render is made by a browser and by an ffmpeg. Which ones — which BYTES — is a
 * question that has to be answered at the boundary where the processes are actually
 * started, because that is the only place where the answer is evidence rather than a
 * guess. An install tree says what COULD be run; a version banner says what a binary
 * SAYS about itself; a cache key says what a previous run used. Only the launch says
 * what ran.
 *
 * So the policy that already stands in front of every spawn in this process also
 * records, for the tools it recognizes:
 *
 *   - the ABSOLUTE path that was handed to the launcher (a bare command is resolved
 *     through the PATH and the cwd OF THAT LAUNCH, and the RESOLVED path is what is
 *     launched, so the recorded path is the launched one and not a guess about it);
 *   - the file identity (device, inode, size, mtime, ctime) of that file BEFORE the
 *     launch;
 *   - the SHA-256 of that file's bytes BEFORE the launch — read from the file, then
 *     the file is launched;
 *   - and, at the end of the render, the file is READ AGAIN: its identity and its
 *     SHA-256 are taken from the file once more, and the record only stands when both
 *     are the same as they were before the launch.
 *
 * The rules that make the record usable are deliberately strict, and every one of them
 * makes the record SMALLER rather than bigger:
 *
 *   - only a tool that was really launched is recorded (a launch that failed is not a
 *     tool);
 *   - a tool that cannot be identified is not recorded at all — no install-tree
 *     inference, no PATH probing, no version banner;
 *   - a file that changed between the launch and the end of the run is not recorded,
 *     because the bytes that ran are then not the bytes that were hashed;
 *   - two DIFFERENT executables of the same kind are not recorded either: the honest
 *     answer is that this kind is unbound, and picking one of them would be a guess;
 *   - repeated launches of the SAME executable are one identity, because they are one
 *     file.
 *
 * Only the tools this policy names are resolved and substituted. Every other command
 * is launched exactly as it was before, byte for byte and argument for argument.
 *
 * Nothing here relaxes anything. The argv policy, the process group and the local
 * protocol rules are unchanged, and this record is evidence about a render that already
 * happened — it never decides whether a render may happen.
 * ========================================================================= */

/** The tool kinds this policy can name. */
export const RENDER_TOOL_KINDS = Object.freeze(["chromium", "ffmpeg", "ffprobe"]);

/** Playwright lays the browser out as `chromium-<rev>` or `chromium_headless_shell-<rev>`. */
const PLAYWRIGHT_CHROMIUM_DIRECTORY = /^chromium(_headless_shell)?-\d+$/u;
/**
 * The file names Playwright's browsers carry.
 *
 * The headless shell is `chrome-headless-shell` (Playwright 1.61.1 lays it out as
 * `chromium_headless_shell-<rev>/chrome-headless-shell-linux64/chrome-headless-shell`),
 * and the full browser is `chrome` in `chromium-<rev>/chrome-linux64/`. A name that is
 * not exactly one of these is not a browser, whatever its directory says.
 */
const BROWSER_BINARIES = ["headless_shell", "chrome", "chromium", "chrome-headless-shell"];

/** One launch that was observed. */
const observedLaunches = [];

/** The identity of a file: what makes two observations of it the same file. */
function fileIdentity(path) {
  try {
    const stat = statSync(path, { bigint: true });
    if (!stat.isFile()) return null;
    return [String(stat.dev), String(stat.ino), String(stat.size), String(stat.mtimeNs), String(stat.ctimeNs)].join(":");
  } catch {
    return null;
  }
}

/** The SHA-256 of a file's bytes, read from the file. */
function fileDigest(path) {
  const hash = createHash("sha256");
  const handle = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    const buffer = Buffer.alloc(1024 * 1024);
    for (;;) {
      const read = readSync(handle, buffer, 0, buffer.length, null);
      if (read <= 0) break;
      hash.update(buffer.subarray(0, read));
    }
  } finally {
    closeSync(handle);
  }
  return hash.digest("hex");
}

/** The kind of tool a path is, or null when it is not one this policy names. */
export function renderToolKind(path) {
  if (typeof path !== "string" || path.length === 0) return null;
  const name = basename(path);
  if (name === "ffmpeg") return "ffmpeg";
  if (name === "ffprobe") return "ffprobe";
  if (!BROWSER_BINARIES.includes(name)) return null;
  let directory = dirname(path);
  for (let depth = 0; depth < 6; depth += 1) {
    if (PLAYWRIGHT_CHROMIUM_DIRECTORY.test(basename(directory))) return "chromium";
    const parent = dirname(directory);
    if (parent === directory) break;
    directory = parent;
  }
  return null;
}

/**
 * The PATH and the cwd that ONE launch would use.
 *
 * A launch may carry its own environment and its own working directory, and then the
 * path that its command resolves to is NOT the one this process would resolve. The
 * launch's own PATH and its own cwd are the ones that decide, and they are what this
 * resolution uses.
 */
function launchEnvironment(options) {
  const env = options !== null && typeof options === "object" && options.env !== null && typeof options.env === "object"
    ? options.env
    : null;
  const path = typeof env?.PATH === "string" ? env.PATH : (process.env.PATH ?? "");
  const cwd = typeof options?.cwd === "string" && options.cwd.length > 0 ? options.cwd : process.cwd();
  return { path, cwd };
}

/** The absolute path of a bare command, resolved the way that launch would resolve it. */
function resolveBareCommand(command, environment) {
  if (process.platform === "win32") return null;
  if (!/^[A-Za-z0-9._+-]+$/u.test(command)) return null;
  for (const directory of environment.path.split(delimiter)) {
    if (directory.length === 0) continue;
    const candidate = directory.startsWith("/")
      ? join(directory, command)
      : resolve(environment.cwd, directory, command);
    try {
      accessSync(candidate, constants.X_OK);
      if (statSync(candidate).isFile()) return candidate;
    } catch {
      // Not here: the launcher keeps looking, and so does this.
    }
  }
  return null;
}

/**
 * What one launch is about to run, read BEFORE it runs.
 *
 * The candidate is the resolved path, the file's identity and the file's digest, all
 * taken before the launch. A launch that does not happen is never registered, and the
 * candidate is not the record: the record is what survives the check at the end of the
 * render, when the file is read again.
 */
function launchCandidate(command, options) {
  if (typeof command !== "string" || command.length === 0) return null;
  const environment = launchEnvironment(options);
  const bare = !command.includes("/") && !command.includes("\\");
  let resolved = null;
  if (bare) resolved = resolveBareCommand(command, environment);
  else if (command.startsWith("/")) resolved = command;
  else resolved = resolve(environment.cwd, command);
  if (resolved === null) return null;
  // Only the tools this policy names are resolved and substituted. Everything else is
  // launched exactly as it was.
  const kind = renderToolKind(resolved);
  if (kind === null) return null;
  let normalized;
  try { normalized = realpathSync(resolved); } catch { return null; }
  const identity = fileIdentity(normalized);
  if (identity === null) return null;
  let digest;
  try { digest = fileDigest(normalized); } catch { return null; }
  return { kind, path: normalized, identity, digest, launched: bare ? resolved : command };
}

/** Forget every observation — a worker process starts empty, and a test starts empty. */
export function resetObservedToolLaunches() {
  observedLaunches.length = 0;
}

/**
 * The identity of the tools that really ran.
 *
 * The list is what the render can PROVE: one entry per kind, with the absolute path of
 * the file that ran and the SHA-256 of its bytes. The file is READ AGAIN here, and the
 * record only stands when the file is still the same file with the same bytes it was
 * before the launch. A kind that was never launched, that could not be identified,
 * that changed while it ran, or that was launched as two different files is simply not
 * in the list.
 */
export function observedToolIdentities() {
  const byKind = new Map();
  for (const launch of observedLaunches) {
    const existing = byKind.get(launch.kind);
    if (existing === undefined) { byKind.set(launch.kind, { ...launch, count: 1 }); continue; }
    existing.count += 1;
    // Two different executables of one kind: the kind is unbound, and no one of them
    // may be picked.
    if (existing.path !== launch.path || existing.digest !== launch.digest) existing.conflicted = true;
  }
  const identities = [];
  for (const kind of RENDER_TOOL_KINDS) {
    const launch = byKind.get(kind);
    if (launch === undefined) continue;
    if (launch.conflicted === true) continue;
    // The file is read again, now: the digest that goes into the record comes from the
    // file itself, and the file has to be the one that was launched.
    const identity = fileIdentity(launch.path);
    if (identity === null || identity !== launch.identity) continue;
    let digest;
    try { digest = fileDigest(launch.path); } catch { continue; }
    if (digest !== launch.digest) continue;
    identities.push({ tool: kind, binary_path: launch.path, binary_sha256: digest });
  }
  return identities;
}

export function installMediaProcessPolicy() {
  for (const method of ["spawn", "spawnSync", "execFile"]) {
    const original = childProcess[method];
    childProcess[method] = function(command, args, ...rest) {
      // Playwright explicitly asks for detached:true on POSIX. Without overriding
      // that option, the browser escapes the worker group which MAIN owns/kills.
      // Normalize Node's omitted-args/options/callback overloads before the policy.
      if (!Array.isArray(args)) {
        if (args !== undefined) rest.unshift(args);
        args = [];
      }
      const options = rest[0];
      if (options !== null && typeof options === "object") {
        rest[0] = { ...options, detached: false };
      } else {
        if (options === null || options === undefined && rest.length > 0) rest.shift();
        rest.unshift({ detached: false });
      }
      // What this launch is about to run, read before it runs.
      const candidate = launchCandidate(command, rest[0]);
      // The path that is really launched is the path that is recorded. A bare command
      // of a tool this policy names is resolved through the launch's own PATH and the
      // resolved path is what the launcher receives, so the two can never disagree.
      const launched = candidate === null ? command : candidate.launched;
      const child = Reflect.apply(original, this, [launched, localMediaArgs(launched, args), ...rest]);
      // Only a launch that really happened is evidence.
      if (candidate !== null) {
        if (child !== null && typeof child === "object" && typeof child.once === "function") {
          child.once("spawn", () => { observedLaunches.push(candidate); });
        } else if (method === "spawnSync") {
          const result = child;
          if (result !== null && typeof result === "object" && result.error === undefined) observedLaunches.push(candidate);
        }
      }
      return child;
    };
  }
  // The pinned modules use named ESM imports from node:child_process.
  syncBuiltinESMExports();
}

/** Native render() reports page failures as output lines, despite a successful encode. */
export function nativeOutputProblems(result) {
  if (!Array.isArray(result?.lines)) return ["native renderer returned no output evidence"];
  return result.lines.filter((line) => typeof line === "string" && /^\s*✗/u.test(line));
}
