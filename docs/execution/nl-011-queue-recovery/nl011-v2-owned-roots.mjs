/**
 * NL-011 · the isolated v2 Host driver · the OWNED roots the round creates.
 *
 * Production owns a runtime root: `runtimeRoot()` in `src/host/agent-driven/owned-runtime.ts`
 * refuses any directory that somebody other than this user can reach — it throws
 * `RUNTIME_OWNERSHIP_UNVERIFIED` unless the mode has no group bit and no other bit.
 * A directory that the driver creates BEFORE the Host starts has to satisfy that rule
 * from the moment it exists: `mkdirSync` without a mode leaves a directory at 0755
 * under the ordinary umask, and the Host then refused the round at its very first
 * constructor, before any producer started.
 *
 * So the round creates its roots through this module and nowhere else: the directory is
 * made private and the module says what it made. The mode is set EXPLICITLY after the
 * creation, because the mode of a `mkdir` is masked by the umask — a `mkdir` with mode
 * 0700 under umask 0027 would still be 0700, but a `mkdir` with mode 0755 under umask
 * 0022 is 0755, and a root that is world-readable is exactly what production refuses.
 *
 * A LINK at the place of the root is never followed and never "repaired": an aliased
 * root is a different root, and production refuses it for a different reason
 * (`RUNTIME_ROOT_ALIAS_REJECTED`). This module refuses it too, before it touches
 * anything.
 *
 * Plain ESM JavaScript on purpose, like `nl011-v2-isolated-modules.mjs`: the driver is
 * a `.ts` file and the test is a `.ts` file, and neither may need a build step.
 * The types live in `nl011-v2-owned-roots.d.mts`.
 */
import { chmodSync, lstatSync, mkdirSync } from "node:fs";
import { join } from "node:path";

/** What is at the place where a root has to be. */
function readPlace(path) {
  let stat;
  try { stat = lstatSync(path); } catch { return { exists: false, is_link: false, is_dir: false, mode: 0, private: false }; }
  const mode = stat.mode & 0o777;
  return {
    exists: true,
    is_link: stat.isSymbolicLink(),
    is_dir: stat.isDirectory(),
    mode,
    // Private means: a real directory, and nobody but this user can reach it.
    private: !stat.isSymbolicLink() && stat.isDirectory() && (mode & 0o077) === 0,
  };
}

/**
 * What is at the place where a root has to be.
 *
 * `lstat` and not `exists`: a link to a directory exists, and the difference between
 * "there is a root here" and "there is a LINK to a root somewhere else" is exactly the
 * difference between a root this round owns and one it merely points at.
 */
export function describeRootMode(path) {
  return readPlace(path);
}

/**
 * The creation of a root that production will accept.
 *
 * The directory is created private, the mode is set explicitly (the umask masks the
 * mode of a `mkdir`), and the result is verified: a root that is still not private
 * after that is a failure the caller must see, not a root to start a round with.
 */
export function createPrivateRoot(path) {
  const before = readPlace(path);
  if (before.is_link) {
    throw new Error(`PRECONDITION_MISSING: the root ${path} is a link, not a directory`);
  }
  mkdirSync(path, { recursive: true, mode: 0o700 });
  // The umask masked the mode of the creation; say it plainly.
  chmodSync(path, 0o700);
  const after = readPlace(path);
  if (!after.private) {
    throw new Error(`PRECONDITION_MISSING: the root ${path} is not private (mode ${after.mode.toString(8)})`);
  }
  return {
    path,
    mode: after.mode,
    private: after.private,
    existed_before: before.exists,
    was_private_before: before.private,
    was_link_before: before.is_link,
  };
}

/**
 * The roots the round creates under its acceptance root.
 *
 * The driver calls THIS and nothing else, so the roots it leaves behind are the roots
 * this module made — and a test can exercise exactly the creation the round performs,
 * against production's own verifier.
 */
export function createRoundRoots(acceptanceRoot) {
  return [
    createPrivateRoot(join(acceptanceRoot, "local-assets", "source")),
    createPrivateRoot(join(acceptanceRoot, "local-assets", "storage")),
  ];
}
