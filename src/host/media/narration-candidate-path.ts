/**
 * The scope of one path inside the configured local-asset source root.
 *
 * A generated narration candidate is published by the Host into its own reserved
 * directory, partitioned by the project that produced it. Everything else in the root
 * keeps the shared semantics it always had: it belongs to no project, and every project
 * may enumerate it, hash it and register it.
 *
 * This module is the ONE scope predicate. Enumeration, the trusted candidate credential
 * and the final registry landing all ask the same question here, so a path can never be
 * listed under one rule and registered under another.
 *
 * It decides by the path alone. It never reads the disk, never resolves a symlink and
 * never proves a byte: identity, ownership and content stay with the existing registry.
 */

export const NARRATION_CANDIDATE_DIRECTORY = 'narralens-narration-candidates';

/** The existing controlled project id, unchanged. It is a path segment now, so it must
 * be exactly the id the Host already issues - never a wider one. */
export const NARRATION_CANDIDATE_PROJECT_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;

const CANDIDATE_FILE = /^narration-([a-f0-9]{64})\.wav$/;
const SHA256 = /^[a-f0-9]{64}$/;

/**
 * What one relative path is.
 *
 * - `outside` - not under the reserved directory. Ordinary shared material.
 * - `legacy_unpartitioned` - a direct child of the reserved directory, i.e. an
 *   experimental candidate published before the project partition existed. It stays on
 *   disk exactly where it is; no migration is performed and none is implied.
 * - `owned` - a well formed candidate of exactly one project.
 * - `malformed` - under the reserved directory but not a candidate of any project.
 */
export type NarrationCandidateScope =
  | { readonly kind: 'outside' }
  | { readonly kind: 'legacy_unpartitioned' }
  | { readonly kind: 'owned'; readonly project_id: string; readonly sha256: string }
  | { readonly kind: 'malformed' };

/** The refusal of a caller that names an unusable project or digest. */
export class NarrationCandidatePathError extends Error {
  readonly code = 'NARRATION_CANDIDATE_PATH_INVALID';
  constructor(readonly detail: string) {
    super(`Invalid narration candidate path (${detail})`);
    this.name = 'NarrationCandidatePathError';
  }
}

/** Classify one `/`-separated relative path. Nothing outside the reserved directory is
 * examined beyond its first segment, so ordinary material keeps its existing rules. */
export function narrationCandidateScope(relativePath: string): NarrationCandidateScope {
  const parts = typeof relativePath === 'string' ? relativePath.split('/') : [];
  if (parts[0] !== NARRATION_CANDIDATE_DIRECTORY) return { kind: 'outside' };
  // A direct child of the reserved directory is the pre-partition layout. It is kept,
  // and it is out of every project's scope.
  if (parts.length === 2) return { kind: 'legacy_unpartitioned' };
  if (parts.length !== 3) return { kind: 'malformed' };
  const project = parts[1]!, file = CANDIDATE_FILE.exec(parts[2]!);
  if (!NARRATION_CANDIDATE_PROJECT_ID.test(project) || !file) return { kind: 'malformed' };
  return { kind: 'owned', project_id: project, sha256: file[1]! };
}

/**
 * May this project enumerate, hash and register this path?
 *
 * Shared material: yes, exactly as before. A candidate: only the project that owns it.
 * The comparison is the whole controlled id - a prefix, a case change or a decoration of
 * another project's id is another project.
 */
export function isSourcePathInProjectScope(relativePath: string, projectId: string): boolean {
  const scope = narrationCandidateScope(relativePath);
  if (scope.kind === 'outside') return true;
  return scope.kind === 'owned' && scope.project_id === projectId;
}

/** The directory one project's candidates are published into, relative to the source
 * root. The Host creates it; nothing else does. */
export function narrationCandidateDirectory(projectId: string): string {
  if (typeof projectId !== 'string' || !NARRATION_CANDIDATE_PROJECT_ID.test(projectId))
    throw new NarrationCandidatePathError('project_id');
  return `${NARRATION_CANDIDATE_DIRECTORY}/${projectId}`;
}

/** The publication path of one receipt-confirmed candidate, relative to the source root.
 * The final name carries the content digest, so the same content of the same project
 * always lands on the same name. */
export function narrationCandidateRelativePath(projectId: string, sha256: string): string {
  if (typeof sha256 !== 'string' || !SHA256.test(sha256))
    throw new NarrationCandidatePathError('sha256');
  return `${narrationCandidateDirectory(projectId)}/narration-${sha256}.wav`;
}
