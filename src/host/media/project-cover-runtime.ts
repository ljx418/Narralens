import { resolve } from 'node:path';
import { ProductError } from '../creative/trusted-context.js';
import type { NativeDraftCover } from '../render/assembly-ports.js';
import { readFrozenProjectCover, type FrozenProjectCover } from './project-cover-freeze.js';
import { coverRootCarrying, coverRootsOf } from './project-cover-roots.js';

/**
 * THE RUNTIME COVER (NL-010 正式封面采用合同 ¶2).
 *
 * The contract says two things that have to hold together:
 *
 * - the follow-up task FREEZES the chosen cover into the durable job input, and the
 *   runtime CONSUMES ONLY that frozen fact — it never reads the latest candidates;
 * - a task that chose no cover still delivers through the old chain.
 *
 * This module is the consumer. It reads the frozen fact, proves that the fact is the
 * one that was frozen, and hands the assembler a cover. It never opens the candidate
 * root's candidate set, never looks at a review package and never asks a registry
 * whether the source is still there: the frozen fact carries the rights of the cover
 * and the assembler re-proves them against the draft's own registered assets.
 *
 * The absolute path is a Host-only input and never becomes a fact, a name or a
 * message: the frozen fact carries the location INSIDE the private candidate root and
 * the root itself is supplied by the Host at read time.
 */

/** The shape of the frozen fact as it travels in the public task input. */
export interface FrozenCoverBinding {
  readonly format: 'narralens.project-cover-binding@1';
  readonly document: string;
  readonly digest: string;
}

/**
 * The cover roots of one Host, resolved once.
 *
 * The READ root is where the compiled covers live and where a frozen cover is read
 * back from. It is a STABLE configuration: it does not move when the Host stops
 * issuing new bindings, so an old Job, its summary and its frozen media keep
 * reading back exactly as they were frozen.
 *
 * The WRITE root is the **explicitly authorised purpose root** of the candidate
 * PRODUCTION. It is a separate fact on purpose:
 *
 * - it is only ever a root the Host was CONFIGURED with (`cover_candidate_root`);
 * - it is NEVER the read root and NEVER a derived fallback: a Host that was not given
 *   a writable root has no write root at all (`null`), and a production that has no
 *   write root refuses itself instead of writing into a read root or an archive root
 *   that was never authorised for writing;
 * - the READ side still reads BOTH roots (`read_roots`), so a candidate that was
 *   produced into the write root stays readable. The trust surface is not widened:
 *   both roots are Host configuration, and the anchored read proves each of them from
 *   its own trusted parent.
 *
 * The ISSUING permission is separate: it only decides whether the Host may DERIVE a
 * new binding from an accepted cover decision. Stopping the issuing stops the new
 * derivation and nothing else — the read root, the old Jobs and the frozen media
 * stay where they are.
 *
 * The PRODUCTION permission is separate again: it decides whether the Host may
 * PRODUCE new candidates at all. Stopping it stops the new production and nothing
 * else: the old receipts, the old candidate sets and the old review packages stay
 * readable, and a new request commits nothing.
 */
export interface CoverRoots {
  /** The stable root every cover read goes through. */
  readonly read_root: string;
  /** The explicitly authorised writable root of the candidate production, or null. */
  readonly write_root: string | null;
  /** Every root a cover read may go through: the read root and the write root. */
  readonly read_roots: readonly string[];
  /** Whether this Host may derive new cover bindings. */
  readonly may_issue: boolean;
  /** Whether this Host may produce new cover candidates. */
  readonly may_produce: boolean;
}

/**
 * Resolve the roots and the permissions of one Host.
 *
 * The read root is the explicit read root, else the candidate root, else the default
 * private root next to the created root. The issuing permission needs a candidate
 * root: without one there is no candidate set to read and no cover to freeze.
 *
 * The WRITE root is the configured candidate root and NOTHING else: there is no
 * fallback to the read root and no fallback to the default archive-like root next to
 * the created root. A Host without that configuration has no write root, and the
 * production is unavailable there.
 */
export function resolveCoverRoots(input: {
  readonly cover_candidate_root?: string | undefined;
  readonly cover_candidate_read_root?: string | undefined;
  readonly cover_issuing_enabled?: boolean | undefined;
  /** Whether the candidate production may run. `false` stops the production only. */
  readonly cover_candidate_production_enabled?: boolean | undefined;
  readonly created_root: string;
}): CoverRoots {
  const present = (value: string | undefined): value is string =>
    typeof value === 'string' && value.trim().length > 0;
  const read_root = present(input.cover_candidate_read_root)
    ? input.cover_candidate_read_root
    : present(input.cover_candidate_root)
      ? input.cover_candidate_root
      : `${input.created_root}-cover-candidates`;
  const write_root = present(input.cover_candidate_root) ? input.cover_candidate_root : null;
  const read_roots = write_root === null || write_root === read_root ? [read_root] : [read_root, write_root];
  return {
    read_root,
    write_root,
    read_roots,
    may_issue: present(input.cover_candidate_root) && input.cover_issuing_enabled !== false,
    may_produce: write_root !== null && input.cover_candidate_production_enabled !== false,
  };
}

const refused = (message: string) => new ProductError('INVALID_REQUEST', message);

/**
 * Read the frozen cover of a task.
 *
 * A task without a frozen cover has no cover: the answer is null and the old chain
 * delivers exactly as it did before. A task WITH a frozen cover gets the cover the
 * decision approved — or a refusal, never a silent downgrade to "no cover".
 */
export function readTaskFrozenCover(input: {
  /** The frozen fact of the task. Absent when the task chose no cover. */
  readonly binding?: FrozenCoverBinding | null | undefined;
  /** The private candidate root of this Host. */
  readonly private_candidate_root: string;
  /**
   * Every root the frozen cover may live in.
   *
   * A cover that was produced into the WRITE root is read back from there, and a
   * cover that was produced before the write root existed is read back from the
   * READ root. The roots are Host configuration; nothing outside them is opened.
   */
  readonly private_candidate_roots?: readonly string[] | undefined;
  /** The project the task belongs to. */
  readonly project_id: string;
  /** The run the task belongs to. */
  readonly run_id: string;
}): NativeDraftCover | null {
  const binding = input.binding;
  if (binding === null || binding === undefined) return null;
  if (typeof binding !== 'object') {
    throw refused('The frozen cover fact of the task is not usable.');
  }
  if (binding.format !== 'narralens.project-cover-binding@1') {
    throw refused('The frozen cover fact of the task is not usable.');
  }
  if (typeof input.private_candidate_root !== 'string' || input.private_candidate_root.trim().length === 0) {
    throw refused('The frozen cover fact of the task is not usable.');
  }
  const frozen = readFrozenProjectCoverSafely(binding);
  if (frozen.project_id !== input.project_id) {
    throw refused('The frozen cover fact of the task belongs to another project.');
  }
  if (frozen.run_id !== input.run_id) {
    throw refused('The frozen cover fact of the task belongs to another run.');
  }
  return coverOf(frozen, coverRootCarrying(coverRootsOf(input), frozen.cover.relative_path));
}

/**
 * Read the frozen fact, or refuse it with the code the contract already allows.
 *
 * The frozen fact carries its own digest, so a document that was edited after it was
 * frozen does not read back: the refusal is the task's, not a silent downgrade to
 * "this task has no cover".
 */
function readFrozenProjectCoverSafely(binding: FrozenCoverBinding): FrozenProjectCover {
  try {
    return readFrozenProjectCover({ document: binding.document, digest: binding.digest });
  } catch {
    throw refused('The frozen cover fact of the task is not the fact that was frozen.');
  }
}

/**
 * The cover the assembler receives.
 *
 * Every fact comes from the frozen document: the identity of the chosen candidate,
 * the bytes it named, the rights it inherited and the digest that binds the whole
 * selection. Only the absolute location is resolved, and only against the private
 * candidate root the Host owns.
 */
export function coverOf(frozen: FrozenProjectCover, privateCandidateRoot: string): NativeDraftCover {
  const selection = frozen.selection;
  const cover = frozen.cover;
  return {
    project_id: frozen.project_id,
    cover_id: selection.cover_id,
    candidate_set_id: selection.candidate_set_id,
    source_asset_id: selection.source_asset_id,
    absolute_path: resolve(privateCandidateRoot, cover.relative_path),
    sha256: selection.sha256,
    bytes: cover.bytes,
    width: cover.width,
    height: cover.height,
    source: cover.source,
    license: cover.license,
    rights_ref: cover.rights_ref,
    selection_digest: selection.selection_digest,
  };
}
