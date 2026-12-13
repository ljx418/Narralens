import { describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AssetLicense, AssetSource } from '../../../src/contracts/types.js';
import {
  PrivateReadError,
  readPrivateFile,
} from '../../../src/host/media/project-cover-private-read.js';
import {
  ProjectCoverError,
  readProjectCoverCandidates,
} from '../../../src/host/media/project-cover-candidate.js';
import {
  coverCandidateId,
  coverCandidateSetId,
} from '../../../src/host/media/cover-candidate-media.js';

/**
 * THE PRIVATE ROOT DEFENCE (NL-010 封面候选读侧 · A 的定点防御回归).
 *
 * 独立复核 A2 留下的两点，这一条文件只钉这两点，外加各自必要的正控：
 *
 *   1. **配置所命名的私有根自己是一个链接**。原来的根是按路径打开的（`O_NOFOLLOW`
 *      只管末级），而身份核对用的 `statSync(root)` 会**跟随**根的链接：配置里的根若
 *      是指向别处的别名，打开的和比对的其实是同一个目标，读回的是**别处**的字节。
 *      现在根从它的**受信父目录**里按名字打开（`O_NOFOLLOW`），并与父目录里那个
 *      **条目**比 `dev`/`ino` ⇒ 根是链接就被拒。
 *   2. **候选数过量**。清单的格式与「恰好两项」是清单自己的事实，所以它**在任何
 *      PNG 被打开之前**就被校验：一个点了三项的清单一次文件都不该打开。
 *
 * 另外把**受信边界**写死成用例：受信的是**根的父目录**（配置的目录），根自己的
 * 那个名字必须是真的目录条目。父目录之上的别名是**配置**的事，这一层不假装能证。
 *
 * 这些用例只碰临时目录、真实文件和生产自己的读函数：没有 Host、没有数据库、
 * 没有渲染、没有影片。
 */

/** The message the reader uses when the MANIFEST itself is not usable. */
const MANIFEST_REFUSAL = 'The cover candidate set is not usable.';
/** The message the reader uses when a PNG is not the one that was recorded. */
const PNG_REFUSAL = 'The compiled cover is not the one that was recorded.';

const PROJECT = 'project-1';
const ASSET = 'asset-1';
const SOURCE_SHA = 'a'.repeat(64);
const SOURCE: AssetSource = { kind: 'owned', label: 'Diagnostic local source' };
const LICENSE: AssetLicense = { status: 'cleared', label: 'Diagnostic fixture only', commercial_use: true };
const FRAMES: readonly [number, number] = [3, 11];

/** The reason a private read was refused, or the failure of a refusal that did not happen. */
async function reasonOf(work: () => Promise<unknown>): Promise<string> {
  try {
    await work();
  } catch (error) {
    if (error instanceof PrivateReadError) return error.reason;
    throw error;
  }
  throw new Error('The refusal did not happen.');
}

/** The refusal of the candidate reader, with its code and its message. */
async function refusalOf(work: () => Promise<unknown>): Promise<{ code: string; message: string }> {
  try {
    await work();
  } catch (error) {
    if (error instanceof ProjectCoverError) return { code: error.code, message: error.message };
    throw error;
  }
  throw new Error('The refusal did not happen.');
}

interface CoverFixture {
  readonly cover_id: string;
  readonly project_id: string;
  readonly asset_id: string;
  readonly frame_index: number;
  readonly media_type: 'image/png';
  readonly sha256: string;
  readonly bytes: number;
  readonly width: number;
  readonly height: number;
  readonly relative_path: string;
  readonly source: AssetSource;
  readonly license: AssetLicense;
  readonly rights_ref: string;
  /** The bytes this candidate is supposed to have on disk. */
  readonly content: Buffer;
}

interface SetFixture {
  readonly root: string;
  readonly set_id: string;
  readonly covers: readonly CoverFixture[];
  readonly cleanup: () => Promise<void>;
}

/** The bytes of one diagnostic PNG: a real signature and a real body. */
function pngBytes(fill: number): Buffer {
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    Buffer.alloc(64, fill),
  ]);
}

/**
 * A private root with one candidate set: the manifest, and the PNGs of the candidates.
 *
 * The identifiers are the ones the production derives, the digests are the digests of
 * the bytes, and the manifest is written the way the producer writes it. The PNGs
 * themselves are written by `writePngs`, so a case that wants the files to be ABSENT
 * (to prove that no file was opened) simply does not call it.
 */
async function candidateSet(count: number): Promise<SetFixture> {
  const root = await mkdtemp(join(tmpdir(), 'cover-root-defense-'));
  const setId = coverCandidateSetId(PROJECT, ASSET, SOURCE_SHA, FRAMES);
  const directory = join(root, PROJECT, setId);
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const frames: readonly number[] = count <= 2 ? FRAMES.slice(0, count) : [...FRAMES, 17];
  const covers: CoverFixture[] = [];
  for (let index = 0; index < count; index += 1) {
    const frameIndex = frames[index]!;
    const content = pngBytes(index + 1);
    const sha256 = createHash('sha256').update(content).digest('hex');
    covers.push({
      cover_id: coverCandidateId(PROJECT, ASSET, frameIndex, sha256),
      project_id: PROJECT,
      asset_id: ASSET,
      frame_index: frameIndex,
      media_type: 'image/png',
      sha256,
      bytes: content.length,
      width: 8,
      height: 4,
      relative_path: `${PROJECT}/${setId}/cover-${index}.png`,
      source: SOURCE,
      license: LICENSE,
      rights_ref: 'rights-1',
      content,
    });
  }
  await writeFile(join(directory, 'covers.json'), `${JSON.stringify({
    format: 'narralens.cover-candidates@1',
    project_id: PROJECT,
    asset_id: ASSET,
    source_sha256: SOURCE_SHA,
    set_id: setId,
    compiled_at: '2026-12-09T00:00:00.000Z',
    covers: covers.map(({ content, ...cover }) => cover),
  })}\n`, { mode: 0o600 });
  return {
    root,
    set_id: setId,
    covers,
    cleanup: async () => { await rm(root, { recursive: true, force: true }); },
  };
}

/** Put the PNGs of the first `count` candidates on disk. */
async function writePngs(fixture: SetFixture, count: number): Promise<void> {
  for (let index = 0; index < count; index += 1) {
    const cover = fixture.covers[index]!;
    await writeFile(join(fixture.root, PROJECT, fixture.set_id, `cover-${index}.png`), cover.content, { mode: 0o600 });
  }
}

describe('the private root: a link is refused, a missing root is refused', () => {
  it('refuses a configured root whose own name is a link, and reads the same bytes through the real root', async () => {
    const fixture = await candidateSet(2);
    await writePngs(fixture, 2);
    const linkDirectory = await mkdtemp(join(tmpdir(), 'cover-root-link-'));
    const link = join(linkDirectory, 'the-root');
    try {
      // THE CONTROL: through the real root the very same file is read.
      const real = await readPrivateFile({
        private_root: fixture.root,
        relative_path: `${PROJECT}/${fixture.set_id}/cover-0.png`,
        max_bytes: 1024 * 1024,
      });
      expect(real.sha256).toBe(fixture.covers[0]!.sha256);
      expect(real.bytes.subarray(0, 8)).toEqual(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
      // The configured root is a LINK to that directory.
      await symlink(fixture.root, link);
      // It is refused: the configured name has to be a real directory entry, and a
      // link is not one. Nothing of the target is served.
      expect(await reasonOf(() => readPrivateFile({
        private_root: link,
        relative_path: `${PROJECT}/${fixture.set_id}/cover-0.png`,
        max_bytes: 1024 * 1024,
      }))).toBe('ROOT_UNAVAILABLE');
      // And the set that is behind the link is refused the same way.
      const refusal = await refusalOf(() => readProjectCoverCandidates({
        private_candidate_root: link,
        project_id: PROJECT,
        candidate_set_id: fixture.set_id,
      }));
      expect(refusal.code).toBe('COVER_CANDIDATE_UNKNOWN');
      expect(refusal.message).toBe('The cover candidate set does not exist.');
    } finally {
      await rm(linkDirectory, { recursive: true, force: true });
      await fixture.cleanup();
    }
  }, 60000);

  it('refuses a root that is not there at all', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'cover-root-missing-'));
    const missing = join(directory, 'not-there');
    try {
      expect(await reasonOf(() => readPrivateFile({
        private_root: missing,
        relative_path: 'project-1/set-1/cover.png',
        max_bytes: 1024,
      }))).toBe('ROOT_UNAVAILABLE');
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  }, 60000);

  it('takes the parent directory as the trust anchor: a link ABOVE it is the configuration\'s business', async () => {
    // The trusted scope is written down, not hidden: the PARENT of the configured root
    // is trusted (it is configuration), and the root's own name has to be a real
    // directory entry. A link above the parent is therefore accepted — it is the
    // configuration's own alias, and pretending otherwise would be a claim this layer
    // cannot prove.
    const parent = await mkdtemp(join(tmpdir(), 'cover-root-parent-'));
    const aliasDirectory = await mkdtemp(join(tmpdir(), 'cover-root-alias-'));
    const alias = join(aliasDirectory, 'parent-alias');
    try {
      const fixture = await candidateSet(2);
      // The set lives under the aliased parent, under a real directory entry.
      const realRoot = join(parent, 'the-root');
      await mkdir(realRoot, { recursive: true, mode: 0o700 });
      await mkdir(join(realRoot, PROJECT, fixture.set_id), { recursive: true, mode: 0o700 });
      await writeFile(join(realRoot, PROJECT, fixture.set_id, 'covers.json'),
        await readFile(join(fixture.root, PROJECT, fixture.set_id, 'covers.json')), { mode: 0o600 });
      await symlink(parent, alias);
      // The name of the root itself is a real directory entry: the read is admitted.
      const read = await readPrivateFile({
        private_root: join(alias, 'the-root'),
        relative_path: `${PROJECT}/${fixture.set_id}/covers.json`,
        max_bytes: 1024 * 1024,
      });
      expect(read.bytes.length).toBeGreaterThan(0);
      expect(JSON.parse(read.bytes.toString('utf8')).format).toBe('narralens.cover-candidates@1');
      await fixture.cleanup();
    } finally {
      await rm(parent, { recursive: true, force: true });
      await rm(aliasDirectory, { recursive: true, force: true });
    }
  }, 60000);
});

describe('the manifest: the format and the exact count are proved before any PNG is opened', () => {
  it('reads a set of exactly two candidates', async () => {
    const fixture = await candidateSet(2);
    try {
      await writePngs(fixture, 2);
      const candidates = await readProjectCoverCandidates({
        private_candidate_root: fixture.root,
        project_id: PROJECT,
        candidate_set_id: fixture.set_id,
      });
      expect(candidates).toHaveLength(2);
      expect(candidates.map((cover) => cover.cover_id)).toEqual(fixture.covers.map((cover) => cover.cover_id));
      expect(candidates.map((cover) => cover.sha256)).toEqual(fixture.covers.map((cover) => cover.sha256));
      expect(candidates.map((cover) => cover.frame_index)).toEqual([...FRAMES]);
    } finally {
      await fixture.cleanup();
    }
  }, 60000);

  it('refuses a manifest that names three candidates, without opening a single PNG', async () => {
    const fixture = await candidateSet(3);
    try {
      // The FIRST TWO candidates are on disk and are perfect; the third names a file
      // that is not there. A reader that opened the PNGs would read the two good ones
      // and then fail on the third with the refusal about the compiled cover. The
      // refusal is the one about the MANIFEST, so no file was opened at all.
      await writePngs(fixture, 2);
      const refusal = await refusalOf(() => readProjectCoverCandidates({
        private_candidate_root: fixture.root,
        project_id: PROJECT,
        candidate_set_id: fixture.set_id,
      }));
      expect(refusal.code).toBe('COVER_CANDIDATE_INVALID');
      expect(refusal.message).toBe(MANIFEST_REFUSAL);
      expect(refusal.message).not.toBe(PNG_REFUSAL);
    } finally {
      await fixture.cleanup();
    }
  }, 60000);

  it('refuses a manifest that names ONE candidate, without opening a single PNG', async () => {
    const fixture = await candidateSet(1);
    try {
      const refusal = await refusalOf(() => readProjectCoverCandidates({
        private_candidate_root: fixture.root,
        project_id: PROJECT,
        candidate_set_id: fixture.set_id,
      }));
      expect(refusal.code).toBe('COVER_CANDIDATE_INVALID');
      expect(refusal.message).toBe(MANIFEST_REFUSAL);
      expect(refusal.message).not.toBe(PNG_REFUSAL);
    } finally {
      await fixture.cleanup();
    }
  }, 60000);
});
