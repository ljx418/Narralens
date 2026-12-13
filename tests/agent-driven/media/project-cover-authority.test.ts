import { describe, expect, it } from 'vitest';
import { readNativeCoverFact } from '../../../src/host/agent-driven/committed-snapshot-authority.js';
import type { SourceDigestManifest } from '../../../src/contracts/engine-types.js';

/**
 * The committed snapshot authority's cover branch.
 *
 * The facts here are the ones the producer's own plan froze and the ones the
 * committed tree really carries: the branch reads them and refuses when they do not
 * agree. A source with no cover is an ordinary source and stays one.
 */
const COVER_SHA = 'b084e99bec7bfe44779cb65ea1675e14816f4f530e049e39fff7d03e09c6c1c8';
const COVER_PATH = `cover/cover-${COVER_SHA}.png`;
const COVER_ID = `cover-${COVER_SHA.slice(0, 32)}`;
const SELECTION_DIGEST = 'c'.repeat(64);
const SOURCE = { kind: 'derived', label: 'unit fixture owned by test', lineage: ['v1'] };
const LICENSE = { status: 'cleared', label: 'explicit unit-only fact', commercial_use: true };

function coverBlock(): Record<string, unknown> {
  return { cover_id: COVER_ID, candidate_set_id: 'b'.repeat(32), asset_id: COVER_ID, source_asset_id: 'v1',
    relative_path: COVER_PATH, media_type: 'image/png', sha256: COVER_SHA, bytes: 96, width: 8, height: 8,
    source: SOURCE, license: LICENSE, rights_ref: 'rights_v1', selection_digest: SELECTION_DIGEST };
}
function draft(cover?: Record<string, unknown>): unknown {
  return { format: 'narralens.native-draft-plan@1', ...(cover ? { cover } : {}) };
}
function metadata(cover?: Record<string, unknown>): { readonly assets: readonly { asset_id: string; path: string; sha256: string; bytes: number; media_type: string; source: unknown; license: unknown; rights_ref: string }[] } {
  return { assets: [{ asset_id: COVER_ID, path: COVER_PATH, sha256: COVER_SHA, bytes: 96, media_type: 'image/png', source: SOURCE, license: LICENSE, rights_ref: 'rights_v1' },
    { asset_id: 'v1', path: 'assets/video/001-v1.mp4', sha256: 'a'.repeat(64), bytes: 10, media_type: 'video/mp4', source: { kind: 'owned', label: 'unit fixture owned by test' }, license: LICENSE, rights_ref: 'rights_v1' }] };
}
function manifest(cover?: { path: string; sha256: string; size: number }): SourceDigestManifest {
  return { format: 'narralens.source-digest-manifest@1.0', engine: 'openfilm', engine_upstream_sha: 'e'.repeat(64),
    files: [{ path: 'film.html', role: 'entry', sha256: 'f'.repeat(64), size: 10 }],
    assets: [{ path: 'assets/video/001-v1.mp4', asset_id: 'v1', sha256: 'a'.repeat(64), size: 10 },
      ...(cover ? [{ path: cover.path, asset_id: COVER_ID, sha256: cover.sha256, size: cover.size }] : [])] };
}

describe('the committed snapshot authority reads the cover of a committed source', () => {
  it('leaves a source without a cover an ordinary source', () => {
    expect(readNativeCoverFact(draft(), metadata(), manifest())).toBeNull();
  });

  it('reads the cover the producer plan froze', () => {
    const cover = readNativeCoverFact(draft(coverBlock()), metadata(), manifest({ path: COVER_PATH, sha256: COVER_SHA, size: 96 }));
    expect(cover).not.toBeNull();
    expect(cover!.cover_id).toBe(COVER_ID);
    expect(cover!.candidate_set_id).toBe('b'.repeat(32));
    expect(cover!.asset_id).toBe(COVER_ID);
    expect(cover!.relative_path).toBe(COVER_PATH);
    expect(cover!.sha256).toBe(COVER_SHA);
    expect(cover!.bytes).toBe(96);
    expect(cover!.rights_ref).toBe('rights_v1');
    expect(cover!.selection_digest).toBe(SELECTION_DIGEST);
    expect(cover!.source).toEqual(SOURCE);
    expect(cover!.license).toEqual(LICENSE);
  });

  it('refuses a cover the committed tree does not carry', () => {
    expect(() => readNativeCoverFact(draft(coverBlock()), metadata(), manifest())).toThrow(/changed/);
  });

  it('refuses a cover whose committed bytes are not the bytes the plan froze', () => {
    expect(() => readNativeCoverFact(draft(coverBlock()), metadata(), manifest({ path: COVER_PATH, sha256: 'b'.repeat(64), size: 96 }))).toThrow(/changed/);
    expect(() => readNativeCoverFact(draft(coverBlock()), metadata(), manifest({ path: COVER_PATH, sha256: COVER_SHA, size: 95 }))).toThrow(/changed/);
    expect(() => readNativeCoverFact(draft(coverBlock()), metadata(), manifest({ path: 'cover/other.png', sha256: COVER_SHA, size: 96 }))).toThrow(/changed/);
  });

  it('refuses a cover whose rights basis is not the basis the plan froze', () => {
    const cover = coverBlock();
    const other = { ...cover, license: { status: 'cleared', label: 'another label', commercial_use: true } };
    expect(() => readNativeCoverFact(draft(other), metadata(), manifest({ path: COVER_PATH, sha256: COVER_SHA, size: 96 }))).toThrow(/changed/);
    const otherRights = { ...cover, rights_ref: 'rights_other' };
    expect(() => readNativeCoverFact(draft(otherRights), metadata(), manifest({ path: COVER_PATH, sha256: COVER_SHA, size: 96 }))).toThrow(/changed/);
    const otherSource = { ...cover, source: { kind: 'derived', label: 'unit fixture owned by test', lineage: ['v9'] } };
    expect(() => readNativeCoverFact(draft(otherSource), metadata(), manifest({ path: COVER_PATH, sha256: COVER_SHA, size: 96 }))).toThrow(/changed/);
  });

  it('refuses a cover whose staged asset is not the one the plan named', () => {
    const cover = { ...coverBlock(), asset_id: 'cover-' + '9'.repeat(32) };
    expect(() => readNativeCoverFact(draft(cover), metadata(), manifest({ path: COVER_PATH, sha256: COVER_SHA, size: 96 }))).toThrow(/changed/);
  });

  it('refuses a cover block that is not a cover at all', () => {
    for (const broken of [{ ...coverBlock(), cover_id: 'not-a-cover' }, { ...coverBlock(), sha256: 'not-a-digest' },
      { ...coverBlock(), selection_digest: 'not-a-digest' }, { ...coverBlock(), media_type: 'image/jpeg' },
      { ...coverBlock(), bytes: 0 }, { ...coverBlock(), relative_path: '../outside.png' }]) {
      expect(() => readNativeCoverFact(draft(broken), metadata(), manifest({ path: COVER_PATH, sha256: COVER_SHA, size: 96 }))).toThrow(/changed/);
    }
  });
});
