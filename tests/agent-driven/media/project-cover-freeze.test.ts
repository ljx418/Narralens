import { describe, expect, it } from 'vitest';
import { coverCandidateId, coverCandidateSetId } from '../../../src/host/media/cover-candidate-media.js';
import {
  bindProjectCoverSelection,
  type ProjectCoverCandidate,
  type ProjectCoverConfirmation,
} from '../../../src/host/media/project-cover-candidate.js';
import {
  freezeProjectCover,
  frozenProjectCoverDigest,
  frozenProjectCoverDocument,
  readFrozenProjectCover,
} from '../../../src/host/media/project-cover-freeze.js';
import { readTaskFrozenCover } from '../../../src/host/media/project-cover-runtime.js';

/**
 * THE FROZEN COVER FACT.
 *
 * The contract asks for one frozen fact: the workbench's trusted decision is frozen
 * into the durable job input and the runtime consumes only that fact. This file proves
 * the shape of that fact and nothing else — the review, the decision and the trusted
 * confirmation are proved in the adoption test, and the bytes on disk are proved in
 * the candidate test.
 *
 * The candidate identities here are DERIVED with the same functions the compile path
 * uses, so the set and the cover identities in this file are real derivations and
 * not made-up strings.
 */
const PROJECT = 'cover-freeze-project';
const RUN = 'run-cover-freeze';
const OWNER = 'owner-cover';
const ASSET = 'asset-cover-source';
const SOURCE_SHA = 'a'.repeat(64);
const FIRST_SHA = 'b'.repeat(64);
const SECOND_SHA = 'c'.repeat(64);

const SET_ID = coverCandidateSetId(PROJECT, ASSET, SOURCE_SHA, [3, 11]);

const LICENSE = { status: 'cleared' as const, label: 'Diagnostic fixture only', commercial_use: true };
const SOURCE = { kind: 'owned' as const, label: 'Diagnostic local source' };

function candidate(frameIndex: number, sha256: string): ProjectCoverCandidate {
  return {
    cover_id: coverCandidateId(PROJECT, ASSET, frameIndex, sha256),
    candidate_set_id: SET_ID,
    project_id: PROJECT,
    source_asset_id: ASSET,
    source_sha256: SOURCE_SHA,
    frame_index: frameIndex,
    relative_path: `${PROJECT}/${SET_ID}/cover-${frameIndex}.png`,
    media_type: 'image/png',
    sha256,
    bytes: 4096,
    width: 160,
    height: 90,
    source: SOURCE,
    license: LICENSE,
    rights_ref: 'rights_cover',
  };
}

const CANDIDATES = [candidate(3, FIRST_SHA), candidate(11, SECOND_SHA)];
const CHOSEN = CANDIDATES[0]!;

const CONFIRMATION: ProjectCoverConfirmation = {
  format: 'narralens.project-cover-confirmation@1',
  project_id: PROJECT,
  run_id: RUN,
  principal_id: OWNER,
  answer_ref: 'review-decision-cover-1',
  confirmed_at: '2026-12-09T02:03:04.000Z',
};

function selectionOf(chosen: ProjectCoverCandidate = CHOSEN) {
  return bindProjectCoverSelection({
    candidates: CANDIDATES,
    project_id: PROJECT,
    candidate_set_id: SET_ID,
    cover_id: chosen.cover_id,
    sha256: chosen.sha256,
    confirmation: CONFIRMATION,
    scope: { run_id: RUN, principal_id: OWNER },
  });
}

function bindingOf(chosen: ProjectCoverCandidate = CHOSEN) {
  return freezeProjectCover({
    selection: selectionOf(chosen),
    candidate: chosen,
    review_package_id: 'package-cover-1',
    package_version: 1,
    decision_id: 'review-decision-cover-1',
    confirmation_id: 'conf-cover-1',
    action_digest: chosen.sha256,
  });
}

describe('the frozen cover fact', () => {
  it('freezes the approved bytes, the decision that approved them and the rights of the source', () => {
    const binding = bindingOf();
    expect(binding.format).toBe('narralens.project-cover-binding@1');
    expect(binding.project_id).toBe(PROJECT);
    expect(binding.run_id).toBe(RUN);
    expect(binding.principal_id).toBe(OWNER);
    expect(binding.review_package_id).toBe('package-cover-1');
    expect(binding.package_version).toBe(1);
    expect(binding.decision_id).toBe('review-decision-cover-1');
    expect(binding.confirmation_id).toBe('conf-cover-1');
    // The approved bytes are the bytes of the candidate, by digest.
    expect(binding.action_digest).toBe(CHOSEN.sha256);
    expect(binding.selection.cover_id).toBe(CHOSEN.cover_id);
    expect(binding.selection.sha256).toBe(CHOSEN.sha256);
    expect(binding.selection.candidate_set_id).toBe(SET_ID);
    expect(binding.selection.source_asset_id).toBe(ASSET);
    expect(binding.selection.selection_digest).toMatch(/^[a-f0-9]{64}$/u);
    expect(binding.cover.relative_path).toBe(CHOSEN.relative_path);
    expect(binding.cover.bytes).toBe(CHOSEN.bytes);
    expect(binding.cover.width).toBe(CHOSEN.width);
    expect(binding.cover.height).toBe(CHOSEN.height);
    expect(binding.cover.media_type).toBe('image/png');
    // The frozen provenance is the DERIVED one: the cover is derived from the source
    // asset and its lineage names that asset. The source asset's own source stays in
    // the candidate.
    expect(binding.cover.source).toEqual({ kind: 'derived', label: SOURCE.label, lineage: [ASSET] });
    expect(binding.cover.license).toEqual(LICENSE);
    expect(binding.cover.rights_ref).toBe('rights_cover');
  });

  it('reads the frozen fact back exactly, and only as itself', () => {
    const binding = bindingOf();
    const document = frozenProjectCoverDocument(binding);
    const digest = frozenProjectCoverDigest(binding);
    expect(digest).toMatch(/^[a-f0-9]{64}$/u);
    const read = readFrozenProjectCover({ document, digest });
    expect(read).toEqual(binding);
    expect(frozenProjectCoverDocument(read)).toBe(document);
  });

  it('refuses a document that was edited after it was frozen', () => {
    const binding = bindingOf();
    const document = frozenProjectCoverDocument(binding);
    const digest = frozenProjectCoverDigest(binding);
    // The bytes of the cover were changed after the fact was frozen.
    const edited = document.replace('"bytes":4096', '"bytes":4097');
    expect(edited).not.toBe(document);
    expect(() => readFrozenProjectCover({ document: edited, digest })).toThrow();
  });

  it('refuses a digest that does not belong to the document', () => {
    const binding = bindingOf();
    const document = frozenProjectCoverDocument(binding);
    expect(() => readFrozenProjectCover({ document, digest: 'f'.repeat(64) })).toThrow();
  });

  it('refuses to freeze bytes that are not the bytes of the candidate', () => {
    // A decision that approved the OTHER candidate is not a decision about this one.
    expect(() => freezeProjectCover({
      selection: selectionOf(CHOSEN),
      candidate: CHOSEN,
      review_package_id: 'package-cover-1',
      package_version: 1,
      decision_id: 'review-decision-cover-1',
      confirmation_id: 'conf-cover-1',
      action_digest: SECOND_SHA,
    })).toThrow();
  });

  it('refuses to freeze a candidate whose source moved', () => {
    const moved = { ...CHOSEN, source_sha256: 'd'.repeat(64) };
    expect(() => freezeProjectCover({
      selection: selectionOf(CHOSEN),
      candidate: moved,
      review_package_id: 'package-cover-1',
      package_version: 1,
      decision_id: 'review-decision-cover-1',
      confirmation_id: 'conf-cover-1',
      action_digest: CHOSEN.sha256,
    })).toThrow();
  });

  it('refuses to freeze a candidate of another set', () => {
    const foreign = { ...CHOSEN, candidate_set_id: 'e'.repeat(32) };
    expect(() => freezeProjectCover({
      selection: selectionOf(CHOSEN),
      candidate: foreign,
      review_package_id: 'package-cover-1',
      package_version: 1,
      decision_id: 'review-decision-cover-1',
      confirmation_id: 'conf-cover-1',
      action_digest: CHOSEN.sha256,
    })).toThrow();
  });
});

describe('the runtime cover of a task', () => {
  const binding = bindingOf();

  it('is nothing at all when the task chose no cover', () => {
    expect(readTaskFrozenCover({
      binding: null, private_candidate_root: '/tmp/cover-root', project_id: PROJECT, run_id: RUN,
    })).toBeNull();
    expect(readTaskFrozenCover({
      binding: undefined, private_candidate_root: '/tmp/cover-root', project_id: PROJECT, run_id: RUN,
    })).toBeNull();
    expect(readTaskFrozenCover({
      private_candidate_root: '/tmp/cover-root', project_id: PROJECT, run_id: RUN,
    })).toBeNull();
  });

  it('hands the assembler exactly the frozen facts', () => {
    const cover = readTaskFrozenCover({
      binding: { format: 'narralens.project-cover-binding@1', document: frozenProjectCoverDocument(binding), digest: frozenProjectCoverDigest(binding) },
      private_candidate_root: '/private/cover-root',
      project_id: PROJECT,
      run_id: RUN,
    });
    expect(cover).not.toBeNull();
    expect(cover!.project_id).toBe(PROJECT);
    expect(cover!.cover_id).toBe(CHOSEN.cover_id);
    expect(cover!.candidate_set_id).toBe(SET_ID);
    expect(cover!.source_asset_id).toBe(ASSET);
    expect(cover!.sha256).toBe(CHOSEN.sha256);
    expect(cover!.bytes).toBe(CHOSEN.bytes);
    expect(cover!.width).toBe(CHOSEN.width);
    expect(cover!.height).toBe(CHOSEN.height);
    expect(cover!.source).toEqual({ kind: 'derived', label: SOURCE.label, lineage: [ASSET] });
    expect(cover!.license).toEqual(LICENSE);
    expect(cover!.rights_ref).toBe('rights_cover');
    expect(cover!.selection_digest).toBe(binding.selection.selection_digest);
    // The location is resolved against the private root and never becomes a fact of
    // the document itself.
    expect(cover!.absolute_path).toBe(`/private/cover-root/${CHOSEN.relative_path}`);
    expect(frozenProjectCoverDocument(binding)).not.toContain('/private/cover-root');
  });

  it('refuses a fact of another project or another run', () => {
    const document = frozenProjectCoverDocument(binding);
    const digest = frozenProjectCoverDigest(binding);
    expect(() => readTaskFrozenCover({
      binding: { format: 'narralens.project-cover-binding@1', document, digest },
      private_candidate_root: '/private/cover-root', project_id: 'other-project-01', run_id: RUN,
    })).toThrow();
    expect(() => readTaskFrozenCover({
      binding: { format: 'narralens.project-cover-binding@1', document, digest },
      private_candidate_root: '/private/cover-root', project_id: PROJECT, run_id: 'run-other',
    })).toThrow();
  });

  it('refuses a fact that was edited after it was frozen', () => {
    const document = frozenProjectCoverDocument(binding);
    const digest = frozenProjectCoverDigest(binding);
    const edited = document.replace('"height":90', '"height":91');
    expect(edited).not.toBe(document);
    expect(() => readTaskFrozenCover({
      binding: { format: 'narralens.project-cover-binding@1', document: edited, digest },
      private_candidate_root: '/private/cover-root', project_id: PROJECT, run_id: RUN,
    })).toThrow();
  });
});
