import { describe, expect, it } from 'vitest';
import {
  NARRATION_CANDIDATE_DIRECTORY,
  isSourcePathInProjectScope,
  narrationCandidateDirectory,
  narrationCandidateRelativePath,
  narrationCandidateScope,
  NarrationCandidatePathError,
} from '../../../src/host/media/narration-candidate-path.js';

/**
 * The one scope predicate of the narration candidate directory.
 *
 * These are pure cases over the path alone: no disk, no project, no registry. What the
 * Host does with the answer is proved in the integration cases.
 */

const A = 'project_a';
const B = 'project_b';
const SHA_A = 'a'.repeat(64);
const SHA_B = 'b'.repeat(64);

describe('the narration candidate scope', () => {
  it('leaves ordinary shared material outside the scope question entirely', () => {
    for (const path of ['shared-a.wav', 'clips/one.mp4', 'a/b/c/d.wav', `${NARRATION_CANDIDATE_DIRECTORY}-notes/x.wav`, `x${NARRATION_CANDIDATE_DIRECTORY}/y.wav`]) {
      expect(narrationCandidateScope(path)).toEqual({ kind: 'outside' });
      expect(isSourcePathInProjectScope(path, A)).toBe(true);
      expect(isSourcePathInProjectScope(path, B)).toBe(true);
    }
  });

  it('gives a well formed candidate to exactly one project', () => {
    const path = narrationCandidateRelativePath(A, SHA_A);
    expect(path).toBe(`${NARRATION_CANDIDATE_DIRECTORY}/${A}/narration-${SHA_A}.wav`);
    expect(narrationCandidateScope(path)).toEqual({ kind: 'owned', project_id: A, sha256: SHA_A });
    expect(isSourcePathInProjectScope(path, A)).toBe(true);
    // The other project, and anything that is not exactly that id, is another project.
    expect(isSourcePathInProjectScope(path, B)).toBe(false);
    expect(isSourcePathInProjectScope(path, A.toUpperCase())).toBe(false);
    expect(isSourcePathInProjectScope(path, `${A} `)).toBe(false);
    expect(isSourcePathInProjectScope(path, '')).toBe(false);
  });

  it('keeps the pre-partition layout on disk and out of every project scope', () => {
    const legacy = `${NARRATION_CANDIDATE_DIRECTORY}/narration-${SHA_A}.wav`;
    expect(narrationCandidateScope(legacy)).toEqual({ kind: 'legacy_unpartitioned' });
    expect(isSourcePathInProjectScope(legacy, A)).toBe(false);
    expect(isSourcePathInProjectScope(legacy, B)).toBe(false);
    // Even a pre-partition file whose name is not a candidate name stays out.
    expect(narrationCandidateScope(`${NARRATION_CANDIDATE_DIRECTORY}/anything.wav`)).toEqual({ kind: 'legacy_unpartitioned' });
  });

  it('refuses everything else under the reserved directory', () => {
    const malformed = [
      NARRATION_CANDIDATE_DIRECTORY,
      `${NARRATION_CANDIDATE_DIRECTORY}/`,
      `${NARRATION_CANDIDATE_DIRECTORY}/${A}/narration-${SHA_A}.wav/extra`,
      `${NARRATION_CANDIDATE_DIRECTORY}/${A}/narration-${SHA_A}.WAV`,
      `${NARRATION_CANDIDATE_DIRECTORY}/${A}/narration-${SHA_A}.wav `,
      `${NARRATION_CANDIDATE_DIRECTORY}/${A}/narration-${'A'.repeat(64)}.wav`,
      `${NARRATION_CANDIDATE_DIRECTORY}/${A}/narration-${SHA_A.slice(1)}.wav`,
      `${NARRATION_CANDIDATE_DIRECTORY}/${A}/narration.wav`,
      `${NARRATION_CANDIDATE_DIRECTORY}/${A}/other-${SHA_A}.wav`,
      `${NARRATION_CANDIDATE_DIRECTORY}/..`,
      `${NARRATION_CANDIDATE_DIRECTORY}/../${A}/narration-${SHA_A}.wav`,
      `${NARRATION_CANDIDATE_DIRECTORY}/${A}/../${B}/narration-${SHA_A}.wav`,
      `${NARRATION_CANDIDATE_DIRECTORY}/.hidden/narration-${SHA_A}.wav`,
      `${NARRATION_CANDIDATE_DIRECTORY}/${'a'.repeat(65)}/narration-${SHA_A}.wav`,
      `${NARRATION_CANDIDATE_DIRECTORY}/-lead/narration-${SHA_A}.wav`,
    ];
    for (const path of malformed) {
      expect(narrationCandidateScope(path).kind, path).not.toBe('owned');
      expect(isSourcePathInProjectScope(path, A), path).toBe(false);
      expect(isSourcePathInProjectScope(path, B), path).toBe(false);
    }
  });

  it('publishes only the controlled project id and a full content digest', () => {
    expect(narrationCandidateDirectory(A)).toBe(`${NARRATION_CANDIDATE_DIRECTORY}/${A}`);
    expect(() => narrationCandidateDirectory('../escape')).toThrow(NarrationCandidatePathError);
    expect(() => narrationCandidateDirectory('')).toThrow(NarrationCandidatePathError);
    expect(() => narrationCandidateRelativePath(A, 'not-a-digest')).toThrow(NarrationCandidatePathError);
    expect(() => narrationCandidateRelativePath(A, SHA_A.toUpperCase())).toThrow(NarrationCandidatePathError);
    expect(() => narrationCandidateRelativePath(A, SHA_B.slice(1))).toThrow(NarrationCandidatePathError);
  });
});
