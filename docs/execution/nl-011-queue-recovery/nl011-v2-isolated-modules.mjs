/**
 * NL-011 · the isolated v2 Host driver · the MATERIALIZED dependency tree.
 *
 * The round runs inside a COPY of this checkout, and the copy loads its packages out of
 * `node_modules`. When that directory is a LINK into the tree of the working checkout,
 * the copy is not isolated at all: the tree it loads is writable by every lane on the
 * machine. A per-file digest can only DETECT a change of that tree — it cannot make the
 * tree immutable, and it cannot close the window between the last check and the moment
 * the module is loaded. A freeze over a shared, writable tree is a freeze over a moving
 * target.
 *
 * So the dependency tree is COPIED into the isolated root. pnpm's layout survives the
 * copy: the packages are real directories under `.pnpm`, the links between them are
 * RELATIVE, and a relative link still resolves inside the copy — which is exactly what
 * makes the copy independent of the tree it came from.
 *
 * The module does the copy and then PROVES it: every link of the copy is resolved and
 * has to land inside the copy, and the inventory of those links is digested, so a later
 * change to any of them is a change of the execution closure.
 *
 * This module is plain ESM JavaScript on purpose: the candidate builder is a `.mjs`, the
 * type check of the driver is a `.ts` gate, and this module has to be usable by both
 * without a build step. Its types live in `nl011-v2-isolated-modules.d.mts`.
 */
import { createHash } from "node:crypto";
import { cpSync, existsSync, lstatSync, mkdirSync, readdirSync, readlinkSync, realpathSync, rmSync } from "node:fs";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";

/**
 * Whether a path is inside a root.
 *
 * The root itself counts as inside it, and a path that merely starts with the same
 * characters does not (`/tmp/nl011` is not inside `/tmp/nl011-old`).
 */
export function isInside(root, path) {
  if (typeof root !== "string" || root.length === 0) return false;
  if (typeof path !== "string" || path.length === 0) return false;
  const from = resolve(root);
  const to = resolve(path);
  if (from === to) return true;
  return to.startsWith(from.endsWith(sep) ? from : from + sep);
}

function safeRealpath(path) {
  try { return realpathSync(path); } catch { return ""; }
}

/**
 * The inventory of a dependency tree.
 *
 * `root` is the root the tree has to stay inside — the isolated copy, not the tree
 * itself, because a link that leaves the tree but stays inside the copy is still a link
 * the copy owns. `modulesPath` is the tree that is audited.
 *
 * Every link is resolved TWICE: once literally (the target string read out of the link,
 * against the directory of the link) and once physically (the real path the link leads
 * to). A link that leaves the copy by either route is an ESCAPING link, and a link whose
 * target is not there is BROKEN. The digest covers the path, the target and both flags,
 * so a link that is repointed, a link that is broken and a link that escapes all move
 * the digest.
 */
export function auditModuleTree(root, modulesPath) {
  const containment = safeRealpath(root) || resolve(root);
  const records = [];
  let files = 0;
  let bytes = 0;
  let escaping = 0;
  let broken = 0;

  const walk = (absolute) => {
    let entries;
    try { entries = readdirSync(absolute, { withFileTypes: true }); } catch { return; }
    for (const entry of entries) {
      const child = join(absolute, entry.name);
      if (entry.isSymbolicLink()) {
        let target = "";
        try { target = readlinkSync(child); } catch { target = ""; }
        const literal = isAbsolute(target) ? resolve(target) : resolve(dirname(child), target);
        const physical = safeRealpath(child);
        const isBroken = physical === "";
        const escapes = !isInside(containment, literal) || (!isBroken && !isInside(containment, physical));
        if (isBroken) broken += 1;
        if (escapes) escaping += 1;
        const name = relative(containment, child).split(sep).join("/");
        records.push(`${name}\t${target}\t${escapes ? "escaping" : "inside"}\t${isBroken ? "broken" : "whole"}`);
        continue;
      }
      if (entry.isDirectory()) { walk(child); continue; }
      if (entry.isFile()) {
        files += 1;
        try { bytes += lstatSync(child).size; } catch { /* the size is not the fact */ }
      }
    }
  };

  if (!existsSync(modulesPath)) {
    return { files: 0, bytes: 0, links: 0, escaping: 0, broken: 0, digest: createHash("sha256").update("").digest("hex") };
  }
  walk(modulesPath);
  records.sort();
  return {
    files,
    bytes,
    links: records.length,
    escaping,
    broken,
    digest: createHash("sha256").update(records.join("\n")).digest("hex"),
  };
}

/**
 * What is at the place where the dependency tree has to be.
 *
 * `lstat` and not `exists`: a link to a directory exists, and the difference between
 * "there is a tree here" and "there is a LINK to a tree somewhere else" is exactly the
 * difference between an isolated copy and a shared one.
 */
export function describeModulePath(path) {
  let stat;
  try { stat = lstatSync(path); } catch { return { exists: false, is_link: false, is_dir: false, target: "" }; }
  if (stat.isSymbolicLink()) {
    let target = "";
    try { target = readlinkSync(path); } catch { target = ""; }
    return { exists: true, is_link: true, is_dir: false, target };
  }
  if (stat.isDirectory()) return { exists: true, is_link: false, is_dir: true, target: "" };
  return { exists: true, is_link: false, is_dir: false, target: "" };
}

/**
 * The copy of a dependency tree, whatever was at the place before.
 *
 * A place that is already occupied is REPLACED, never accepted: a leftover tree of an
 * earlier preparation and a link into the shared tree of the working checkout are two
 * very different things, and only the second one is what this module exists to remove.
 * The link itself is removed — the tree it points at is not touched, because `rm` does
 * not follow a link — and `replaced` says what was there, so that the preparation can
 * write it down.
 */
export function replaceWithMaterializedCopy(source, target) {
  if (!existsSync(source)) throw new Error(`PRECONDITION_MISSING:${source}`);
  const previous = describeModulePath(target);
  rmSync(target, { recursive: true, force: true });
  const materialized = materializeModules(source, target);
  return { ...materialized, replaced: previous };
}

/**
 * The copy of a dependency tree, and the proof that it is independent of its source.
 *
 * The copy keeps the links as they are — verbatim, so that a relative link stays
 * relative and still resolves inside the copy — and the audit that follows says whether
 * every one of them lands inside the copy. `verified` is true only when no link escapes
 * and no link is broken: a copy whose links do not resolve is not an isolated tree, it
 * is a broken one.
 */
export function materializeModules(source, target) {
  if (!existsSync(source)) throw new Error(`PRECONDITION_MISSING:${source}`);
  rmSync(target, { recursive: true, force: true });
  mkdirSync(dirname(target), { recursive: true });
  cpSync(source, target, {
    recursive: true,
    dereference: false,
    verbatimSymlinks: true,
    preserveTimestamps: true,
  });
  const audit = auditModuleTree(dirname(target), target);
  return {
    source: resolve(source),
    target: resolve(target),
    files: audit.files,
    bytes: audit.bytes,
    links: audit.links,
    escaping: audit.escaping,
    broken: audit.broken,
    digest: audit.digest,
    verified: audit.escaping === 0 && audit.broken === 0,
  };
}
