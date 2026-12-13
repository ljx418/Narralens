import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import type { DatabaseSync } from 'node:sqlite';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { nativeSourceFixture, type NativeSourceFixture } from '../integration/helpers/native-source-fixture.js';
import { LocalAssetRegistry } from '../../../src/host/agent-driven/local-asset-registry.js';
import { createTrustedCallerContext, ProductError } from '../../../src/host/creative/trusted-context.js';
import { canonicalDigest, canonicalJson } from '../../../src/host/creative/digest.js';
import { RevisionStore } from '../../../src/host/projects/revision-store.js';
import { ProjectCreationStore, type CreatedSourceFact } from '../../../src/host/projects/project-creation-store.js';
import { snapshotIdFor } from '../../../src/host/projects/snapshot-store.js';
import { ProjectCoverError, type ProjectCoverResolver } from '../../../src/host/media/project-cover-candidate.js';
import { projectCoverCandidateSetDigest } from '../../../src/host/media/project-cover-adoption.js';
import {
  coverAdoptionBaselineDigest,
  coverPackagePromise,
  coverPackagePromiseDigest,
  readCoverAdoptionBaseline,
  verifyCoverAdoptionAuthority,
  type CoverAdoptionBaseline,
} from '../../../src/host/media/project-cover-adoption-authority.js';
import {
  coverFramePositions,
  produceAdoptedCoverFrames,
  type CoverFrameProduction,
} from '../../../src/host/media/project-cover-frame-production.js';

/**
 * NL-010 封面 lane：已采纳的封面候选帧（MAIN 裁定 R2/R3 的**已采纳**方案）。
 *
 * 这一份用例跑的是**真的**东西：真的 Host、真的项目创建、真的原生装配、真的
 * `CreatedSourcePublisher.publish`、真的 `commitPreparedCreatedSource`、真的采用事实
 * （`created_adoption_fact` 与 `created_adopted_source_fact`）、真的登记处（真的 ffprobe、
 * 真的重哈希）、真的 ffmpeg 抽帧、真的 PNG 字节。
 *
 * **选源不再是「整段素材的三分之一」**：封面帧来自**成片真的显示过的那一段**。这一份
 * 用例因此把**同一个权威快照**（`CommittedSnapshotAuthority.acquireNativeFacts`）接进了
 * 生产者：影片自己的片段、生产者自己的计划、几何与权利都来自那**一次**保留的闭包。
 * 正控因此真的证明了「成片只显示了 31 帧」这件事，负控证明了「整段素材的三分之一」
 * （第 30 帧与第 60 帧）**不是**候选：第 60 帧从来没有出现在成片里。
 *
 * **采用是前置**：这一份用例**不写**任何伪的 adopted 行。正控里的采用是**真的那一笔**
 * （原生装配 → 真实发布 → 真实提交 → 真实采用事实）；反例里的「有几何却没有采用」是
 * **只写几何**（`created_source_fact`）而不写采用行——那正是草案第一行的形状。
 */
const exec = promisify(execFile);
const WIDTH = 320;
const HEIGHT = 180;
const FPS = 30;
const NOW_ISO = '2026-12-09T00:00:00.000Z';

interface Fixture {
  readonly native: NativeSourceFixture;
  readonly registry: LocalAssetRegistry;
  readonly resolver: ProjectCoverResolver;
  readonly caller: ReturnType<typeof createTrustedCallerContext>;
  readonly candidateRoot: string;
  readonly geometry: CreatedSourceFact;
  /** The picture segment of the ADOPTED DRAFT (the geometry of the adopted source). */
  readonly video: CreatedSourceFact['assets'][number];
}

/**
 * A real fixture: a real assembly, a real adoption, a real registry.
 *
 * The registry is opened on the SAME roots of the SAME project, so the assets are the
 * ones the fixture really registered, and the owner check and the re-hash are the
 * registry's own.
 */
async function makeFixture(options: {
  readonly distinctVideoFrames?: boolean;
  readonly secondVideoSegment?: 'shorter' | 'longer' | 'tie';
} = {}): Promise<Fixture> {
  const native = await nativeSourceFixture({
    ...(options.distinctVideoFrames === undefined ? { distinctVideoFrames: true } : { distinctVideoFrames: options.distinctVideoFrames }),
    ...(options.secondVideoSegment === undefined ? {} : { secondVideoSegment: options.secondVideoSegment }),
  });
  const registry = new LocalAssetRegistry(native.host.revisions, native.app.creation, {
    sourceRoot: join(native.root, 'inputs'), storageRoot: join(native.root, 'local-assets'),
    projectsRoot: join(native.root, 'projects'), snapshotsRoot: join(native.root, 'snapshots'),
  });
  const caller = createTrustedCallerContext({
    principal_id: 'owner', channel: 'trusted_ui', source: 'trusted_ui', session_ref: 'cover-frame-fixture',
  });
  const geometry = native.app.creation.sourceFact(native.projectId, native.snapshotId);
  if (!geometry) throw new Error('The adopted source has no geometry of its own');
  const video = geometry.assets.find((asset) => asset.media_type.startsWith('video/'));
  if (!video) throw new Error('The adopted source names no picture segment');
  const candidateRoot = await mkdtemp(join(tmpdir(), 'cover-frames-'));
  return {
    native, registry, caller, candidateRoot, geometry, video,
    resolver: { resolve: (project, asset, who) => registry.resolve(project, asset, who) },
  };
}

async function refusal(action: Promise<unknown>): Promise<ProjectCoverError> {
  try {
    await action;
  } catch (error) {
    expect(error).toBeInstanceOf(ProjectCoverError);
    return error as ProjectCoverError;
  }
  throw new Error('the producer was expected to refuse');
}

/** The refusal of a call that is not allowed to answer with a promise. */
function productRefusal(action: () => unknown): ProductError {
  try {
    action();
  } catch (error) {
    expect(error).toBeInstanceOf(ProductError);
    return error as ProductError;
  }
  throw new Error('the call was expected to refuse');
}

describe('the adopted cover frame production: the visible clip of the film is the source', () => {
  let fixture: Fixture;

  beforeAll(async () => {
    fixture = await makeFixture();
  }, 600000);

  afterAll(async () => {
    await fixture?.registry.close();
    await fixture?.native.close();
    await rm(fixture?.candidateRoot ?? '', { recursive: true, force: true });
  });

  function countRows(table: string): number {
    return fixture.native.host.revisions.compose((db: DatabaseSync) =>
      Number(db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get()?.n ?? 0));
  }

  /**
   * The producer, against the REAL adoption and the REAL committed snapshot.
   *
   * The geometry may be injected (it is the ADOPTED DRAFT's geometry, not the film's),
   * and the resolver may be injected (it is the seam of the registration).
   */
  function produce(overrides: {
    readonly geometry?: CreatedSourceFact;
    readonly resolver?: ProjectCoverResolver;
  } = {}): Promise<CoverFrameProduction> {
    return produceAdoptedCoverFrames({
      resolver: overrides.resolver ?? fixture.resolver,
      caller: fixture.caller,
      project_id: fixture.native.projectId,
      stores: {
        revisions: fixture.native.host.revisions,
        creation: overrides.geometry === undefined
          ? fixture.native.app.creation
          : { sourceFact: () => overrides.geometry! },
        // THE REAL COMMITTED SNAPSHOT AUTHORITY: the film's own clips, the producer's
        // own plan, the geometry and the rights, read inside ONE retained closure.
        native: fixture.native.authority,
      },
      private_candidate_root: fixture.candidateRoot,
    });
  }

  /** The geometry with one asset changed. */
  function withVideo(change: Partial<CreatedSourceFact['assets'][number]>): CreatedSourceFact {
    return { ...fixture.geometry, assets: [{ ...fixture.video, ...change }] };
  }

  it('reads the real adoption as the baseline of the candidates', () => {
    const baseline = readCoverAdoptionBaseline({
      revisions: fixture.native.host.revisions, project_id: fixture.native.projectId,
    });
    // The baseline IS the commit the fixture really made.
    expect(baseline.transaction_id).toBe(fixture.native.transactionId);
    expect(baseline.snapshot_id).toBe(fixture.native.snapshotId);
    expect(baseline.source_digest).toBe(fixture.native.sourceDigest);
    expect(baseline.revision).toBe(fixture.native.revision);
    // The producer's own provenance: the Run that adopted it.
    expect(baseline.producer_execution.run_id).toBeTruthy();
    expect(baseline.producer_execution.plan_version).toBe(1);
    // The plan digest and the facts digest are ONE digest, by the store's own rule.
    expect(baseline.plan_sha256).toBe(baseline.facts_digest);
    // The digest is stable: the same adoption reads the same.
    const again = readCoverAdoptionBaseline({
      revisions: fixture.native.host.revisions, project_id: fixture.native.projectId,
    });
    expect(coverAdoptionBaselineDigest(again)).toBe(coverAdoptionBaselineDigest(baseline));
    // And it moves when the adoption moves.
    expect(coverAdoptionBaselineDigest({ ...baseline, revision: baseline.revision + 1 }))
      .not.toBe(coverAdoptionBaselineDigest(baseline));
  });

  it('takes the thirds of the window the film really shows, never of the whole source', async () => {
    const before = ['cp_a0_artifact_version', 'cp_a0_review_request', 'cp_a0_content_decision',
      'cp_a0_trusted_confirmation', 'job', 'created_task_input'].map((table) => [table, countRows(table)] as const);

    const production = await produce();

    // THE VISIBLE CLIP: the picture clip of the ADOPTED FILM the frames come out of.
    // The real film shows 31 frames of the picture asset in its FIRST shot, and the
    // second shot shows the remaining 29 — the source itself is 90 frames long.
    expect(production.visible_clip.clip_id).toBe('shot-s1');
    expect(production.visible_clip.asset_id).toBe(fixture.video.asset_id);
    expect(production.visible_clip.offset_frames).toBe(0);
    expect(production.visible_clip.visible_frames).toBe(31);
    expect(production.visible_clip.timeline_frame).toBe(0);
    expect(fixture.video.duration_frames).toBe(90);

    // The two positions are the thirds of the VISIBLE WINDOW, counted in the source's
    // own frames.
    expect(production.frame_indices).toEqual([10, 20]);
    expect(production.frame_indices).toEqual([
      Math.floor(31 / 3), Math.floor((2 * 31) / 3),
    ]);
    // The thirds of the WHOLE source would have been the 30th and the 60th frame: the
    // 60th frame NEVER APPEARS in the finished film (the film shows [0,31) and
    // [31,60)), so it must never be a candidate.
    expect(production.frame_indices).not.toEqual([30, 60]);
    expect(production.frame_indices[0]).toBeGreaterThanOrEqual(0);
    expect(production.frame_indices[1]).toBeLessThan(31);

    // The adopted commit is the one the candidates were taken from.
    expect(production.adopted.transaction_id).toBe(fixture.native.transactionId);
    expect(production.adopted.snapshot_id).toBe(fixture.native.snapshotId);
    expect(production.adopted.source_digest).toBe(fixture.native.sourceDigest);
    expect(production.adopted.baseline_digest).toBe(coverAdoptionBaselineDigest(
      readCoverAdoptionBaseline({ revisions: fixture.native.host.revisions, project_id: fixture.native.projectId }),
    ));

    // Two candidates, really different, out of the registered source.
    expect(production.candidates).toHaveLength(2);
    expect(production.candidates[0]!.sha256).not.toBe(production.candidates[1]!.sha256);
    expect(production.candidates[0]!.cover_id).not.toBe(production.candidates[1]!.cover_id);
    expect(production.candidates[0]!.candidate_set_id).toBe(production.candidate_set_id);
    expect(production.source_asset_id).toBe(fixture.video.asset_id);
    expect(production.source_sha256).toBe(fixture.video.sha256);
    expect(production.candidates[0]!.frame_index).toBe(production.frame_indices[0]);
    expect(production.candidates[1]!.frame_index).toBe(production.frame_indices[1]);

    // The PNG on disk is a real single-frame picture, and its bytes are the recorded ones.
    const file = join(fixture.candidateRoot, production.candidates[0]!.relative_path);
    const bytes = await readFile(file);
    expect(bytes.subarray(0, 8)).toEqual(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
    expect(createHash('sha256').update(bytes).digest('hex')).toBe(production.candidates[0]!.sha256);
    const probe = await exec('ffprobe', ['-v', 'error', '-count_frames', '-show_entries',
      'stream=codec_name,width,height,nb_read_frames', '-of', 'json', file]);
    const stream = (JSON.parse(probe.stdout) as {
      streams?: Array<{ codec_name?: string; width?: number; height?: number; nb_read_frames?: string }>;
    }).streams?.[0];
    expect(stream?.codec_name).toBe('png');
    expect(stream?.width).toBe(WIDTH);
    expect(Number(stream?.nb_read_frames)).toBe(1);

    // The immutable document is the existing construction, and its digest is the set digest.
    expect(production.document.format).toBe('narralens.cover-candidates@1');
    expect(production.document.project_id).toBe(fixture.native.projectId);
    expect(production.document.asset_id).toBe(fixture.video.asset_id);
    expect(production.document.source_sha256).toBe(fixture.video.sha256);
    expect(production.document.covers.map((cover) => cover.frame_index)).toEqual([...production.frame_indices]);
    expect(production.digest).toBe(projectCoverCandidateSetDigest(production.candidates));
    expect(canonicalDigest(production.document)).toBe(production.digest);

    // The publication facts a later transaction needs — and the row identity is the set's.
    expect(production.publication.artifact_id).toBe(production.candidate_set_id);
    expect(production.publication.artifact_kind).toBe('cover');
    expect(production.publication.content_digest).toBe(production.digest);
    expect(canonicalDigest(production.publication.content_json)).toBe(production.publication.content_digest);

    // The protected path never becomes a public fact.
    expect(JSON.stringify(production.document)).not.toContain(fixture.native.root);

    // The producer writes NOTHING.
    for (const [table, count] of before) expect([table, countRows(table)]).toEqual([table, count]);
  }, 300000);

  it('takes the picture segment the film really shows when the draft names more than one', async () => {
    // The draft names a second picture segment. The FILM does not show it, so it is
    // not the source: the source is the segment of the clip the film really shows.
    const second = { ...fixture.video, asset_id: `asset_${'1'.repeat(56)}` };
    const production = await produce({
      geometry: { ...fixture.geometry, assets: [second, fixture.video] },
    });
    expect(production.source_asset_id).toBe(fixture.video.asset_id);
    expect(production.visible_clip.asset_id).toBe(fixture.video.asset_id);
    expect(production.frame_indices).toEqual([10, 20]);
  }, 300000);

  it('refuses a project whose committed source has geometry but no adoption', async () => {
    // The draft's FIRST counterexample: a bootstrap or an ordinary commit that has a
    // valid geometry is NOT an adopted source. The rows below are written by the
    // fixture, and the READ of them is production code.
    const directory = await mkdtemp(join(tmpdir(), 'cover-plain-commit-'));
    const revisions = new RevisionStore(join(directory, 'host.sqlite'));
    try {
      const creation = new ProjectCreationStore(revisions, () => new Date(NOW_ISO));
      const projectId = 'project-plain-commit';
      const digest = 'b'.repeat(64);
      const snapshotId = snapshotIdFor(projectId, digest);
      const geometry: CreatedSourceFact = {
        schema_version: 1, roots: ['film.html', 'media/cover.mp4'], subtitles: [], frame_count: 900,
        fps: { num: 30, den: 1 },
        assets: [{
          asset_id: 'asset_plain', path: 'media/cover.mp4', sha256: 'c'.repeat(64), bytes: 4096,
          media_type: 'video/mp4', duration_frames: 900,
          source: { kind: 'owned', label: 'Diagnostic local source' },
          license: { status: 'cleared', label: 'Diagnostic fixture only', commercial_use: true },
        }],
      };
      revisions.compose((db: DatabaseSync) => {
        db.prepare('INSERT INTO project_state(project_id,revision,updated_at) VALUES(?,0,?)').run(projectId, NOW_ISO);
        db.prepare("INSERT INTO snapshot(snapshot_id,project_id,source_digest,engine,created_at) VALUES(?,?,?,'openfilm',?)")
          .run(snapshotId, projectId, digest, NOW_ISO);
        db.prepare("INSERT INTO active_commit(project_id,revision,snapshot_id,source_digest,engine,transaction_id,created_at) VALUES(?,?,?,?,'openfilm',?,?)")
          .run(projectId, 1, snapshotId, digest, 'txn-plain', NOW_ISO);
        db.prepare('INSERT INTO created_source_fact(project_id,snapshot_id,fact_json,fact_sha256) VALUES(?,?,?,?)')
          .run(projectId, snapshotId, canonicalJson(geometry), canonicalDigest(geometry));
      });
      // The geometry is really there and really readable.
      expect(creation.sourceFact(projectId, snapshotId)).not.toBeNull();
      // But it is not an adoption, and the authority says so.
      const error = productRefusal(() => readCoverAdoptionBaseline({ revisions, project_id: projectId }));
      expect(error.code).toBe('CAPABILITY_UNAVAILABLE');
      expect(error.message).toContain('a created-source fact is not an adoption');
    } finally {
      revisions.close();
      await rm(directory, { recursive: true, force: true });
    }
  }, 120000);

  it('refuses when the project has no committed source at all', () => {
    const directory = mkdtempSync(join(tmpdir(), 'cover-no-commit-'));
    const revisions = new RevisionStore(join(directory, 'host.sqlite'));
    try {
      const error = productRefusal(() => readCoverAdoptionBaseline({
        revisions, project_id: 'project-never-committed',
      }));
      expect(error.code).toBe('CAPABILITY_UNAVAILABLE');
      expect(error.message).toContain('no committed source');
    } finally {
      revisions.close();
      rmSync(directory, { recursive: true, force: true });
    }
  }, 120000);

  it('refuses when the adopted draft names no picture segment', async () => {
    const error = await refusal(produce({
      geometry: {
        ...fixture.geometry,
        assets: fixture.geometry.assets.filter((asset) => !asset.media_type.startsWith('video/')),
      },
    }));
    expect(error.message).toContain('names no picture segment');
  }, 300000);

  it('refuses when the adopted draft does not name the picture segment the film shows', async () => {
    const error = await refusal(produce({ geometry: withVideo({ asset_id: `asset_${'2'.repeat(56)}` }) }));
    expect(error.message).toContain('does not name the picture segment the adopted film shows');
  }, 300000);

  it('refuses an unregistered picture segment and falls back to nothing', async () => {
    // The registration seam refuses, as the registry does for an asset it does not
    // hold. The producer must NOT fall back to another segment or to another asset.
    const refusing: ProjectCoverResolver = {
      resolve: async () => { throw new Error('the asset is not registered'); },
    };
    const error = await refusal(produce({ resolver: refusing }));
    expect(error.message).toContain('not a registered asset of this project');
  }, 300000);

  it('refuses a registered segment whose bytes are not the bytes of the adopted draft', async () => {
    const error = await refusal(produce({ geometry: withVideo({ sha256: 'b'.repeat(64) }) }));
    expect(error.message).toContain('not the bytes of the adopted draft');
  }, 300000);

  it('refuses a segment whose rights are not cleared', async () => {
    const error = await refusal(produce({
      geometry: withVideo({
        license: { status: 'unknown', label: 'Diagnostic fixture only', commercial_use: true },
      }),
    }));
    expect(error.message).toContain('LICENSE_NOT_CLEARED');
  }, 300000);

  it('refuses a segment that is not cleared for commercial use', async () => {
    const error = await refusal(produce({
      geometry: withVideo({
        license: { status: 'cleared', label: 'Diagnostic fixture only', commercial_use: false },
      }),
    }));
    expect(error.message).toContain('COMMERCIAL_USE_NOT_ALLOWED');
  }, 300000);

  it('computes the two thirds of a frame interval', () => {
    expect(coverFramePositions(60)).toEqual([20, 40]);
    expect(coverFramePositions(3)).toEqual([1, 2]);
    expect(() => coverFramePositions(2)).toThrow(ProjectCoverError);
    expect(() => coverFramePositions(0)).toThrow(ProjectCoverError);
  });
});

describe('the visible clip of a film with two real picture assets', () => {
  let longer: Fixture;
  let tie: Fixture;

  beforeAll(async () => {
    longer = await makeFixture({ secondVideoSegment: 'longer' });
    tie = await makeFixture({ secondVideoSegment: 'tie' });
  }, 900000);

  afterAll(async () => {
    await longer?.registry.close();
    await longer?.native.close();
    await rm(longer?.candidateRoot ?? '', { recursive: true, force: true });
    await tie?.registry.close();
    await tie?.native.close();
    await rm(tie?.candidateRoot ?? '', { recursive: true, force: true });
  });

  function produce(fixture: Fixture): Promise<CoverFrameProduction> {
    return produceAdoptedCoverFrames({
      resolver: fixture.resolver,
      caller: fixture.caller,
      project_id: fixture.native.projectId,
      stores: {
        revisions: fixture.native.host.revisions,
        creation: fixture.native.app.creation,
        native: fixture.native.authority,
      },
      private_candidate_root: fixture.candidateRoot,
    });
  }

  it('takes the LONGER visible window: the second picture asset', async () => {
    const production = await produce(longer);
    // The second shot really shows the SECOND asset, and it is the longer window
    // (31 frames against the first shot's 29).
    expect(production.visible_clip.clip_id).toBe('shot-s2');
    expect(production.visible_clip.visible_frames).toBe(31);
    expect(production.visible_clip.timeline_frame).toBe(29);
    expect(production.visible_clip.offset_frames).toBe(0);
    // The source is the SECOND asset, and not the first one.
    expect(production.source_asset_id).not.toBe(longer.video.asset_id);
    expect(production.source_asset_id).toBe(production.visible_clip.asset_id);
    expect(production.frame_indices).toEqual([10, 20]);
    expect(production.candidates).toHaveLength(2);
    expect(production.candidates[0]!.sha256).not.toBe(production.candidates[1]!.sha256);
  }, 300000);

  it('takes the EARLIEST place when the two visible windows are as long', async () => {
    const production = await produce(tie);
    // The two windows are exactly as long (30 frames each), so the place on the
    // timeline decides: the first shot wins, and the source is the FIRST asset.
    expect(production.visible_clip.clip_id).toBe('shot-s1');
    expect(production.visible_clip.visible_frames).toBe(30);
    expect(production.visible_clip.timeline_frame).toBe(0);
    expect(production.source_asset_id).toBe(tie.video.asset_id);
    expect(production.frame_indices).toEqual([10, 20]);
    expect(production.candidates).toHaveLength(2);
    expect(production.candidates[0]!.sha256).not.toBe(production.candidates[1]!.sha256);
  }, 300000);
});

describe('the adopted cover frame production: two positions that give one picture', () => {
  let fixture: Fixture;

  beforeAll(async () => {
    // The diagnostic video of this fixture is ONE solid colour, so two positions of it
    // really are the SAME picture.
    fixture = await makeFixture({ distinctVideoFrames: false });
  }, 600000);

  afterAll(async () => {
    await fixture?.registry.close();
    await fixture?.native.close();
    await rm(fixture?.candidateRoot ?? '', { recursive: true, force: true });
  });

  it('refuses when the two positions do not give two different pictures', async () => {
    const error = await refusal(produceAdoptedCoverFrames({
      resolver: fixture.resolver,
      caller: fixture.caller,
      project_id: fixture.native.projectId,
      stores: {
        revisions: fixture.native.host.revisions,
        creation: fixture.native.app.creation,
        native: fixture.native.authority,
      },
      private_candidate_root: fixture.candidateRoot,
    }));
    // The media layer refuses first: the two frames it really decoded are the same
    // picture. The producer's own comparison is the backstop behind it.
    expect(error.message).toContain('do not give two different frames');
  }, 300000);
});

describe('the adopted package promise: the versioned commitment of one cover', () => {
  let native: NativeSourceFixture;

  beforeAll(async () => {
    native = await nativeSourceFixture({ distinctVideoFrames: true });
  }, 600000);

  afterAll(async () => {
    await native?.close();
  });

  function baseline(): CoverAdoptionBaseline {
    return readCoverAdoptionBaseline({ revisions: native.host.revisions, project_id: native.projectId });
  }

  const CANDIDATE_REF = { id: 'cp_set_cover_1', version: 1, sha256: 'a'.repeat(64) };

  function promiseFacts(overrides: Partial<Parameters<typeof coverPackagePromise>[0]> = {}): {
    readonly promise: ReturnType<typeof coverPackagePromise>;
    readonly digest: string;
  } {
    const base = baseline();
    const promise = coverPackagePromise({
      baseline: base,
      run_id: base.producer_execution.run_id,
      plan_version: base.producer_execution.plan_version,
      run_scope_digest: base.producer_execution.run_scope_digest,
      input_digest: base.producer_execution.input_digest,
      package_id: 'package-cover',
      package_version: 1,
      candidate_ref: CANDIDATE_REF,
      ...overrides,
    });
    return { promise, digest: coverPackagePromiseDigest(promise) };
  }

  it('promises the adopted commit, the run scope and the candidate set by reference', () => {
    const { promise } = promiseFacts();
    expect(promise.project_id).toBe(native.projectId);
    expect(promise.adopted_commit.transaction_id).toBe(native.transactionId);
    expect(promise.adopted_commit.snapshot_id).toBe(native.snapshotId);
    expect(promise.adopted_commit.source_digest).toBe(native.sourceDigest);
    expect(promise.adopted_commit.plan_sha256).toBe(promise.adopted_commit.facts_digest);
    expect(promise.candidate_ref).toEqual(CANDIDATE_REF);
  });

  it('is the same promise for the same facts, and a different one for a moved fact', () => {
    const first = promiseFacts();
    const second = promiseFacts();
    expect(second.digest).toBe(first.digest);
    // The version of the package is part of the promise.
    expect(promiseFacts({ package_version: 2 }).digest).not.toBe(first.digest);
    // So is the version of the candidate set, and its digest.
    expect(promiseFacts({ candidate_ref: { id: 'cp_set_cover_1', version: 2, sha256: 'a'.repeat(64) } }).digest)
      .not.toBe(first.digest);
    expect(promiseFacts({ candidate_ref: { id: 'cp_set_cover_1', version: 1, sha256: 'b'.repeat(64) } }).digest)
      .not.toBe(first.digest);
    // And so is the plan version.
    expect(promiseFacts({ plan_version: 2 }).digest).not.toBe(first.digest);
  });

  it('accepts the real baseline when the package promises exactly that adoption', () => {
    const { digest } = promiseFacts();
    const base = baseline();
    const verified = verifyCoverAdoptionAuthority({
      revisions: native.host.revisions,
      baseline: base,
      project_id: native.projectId,
      run_id: base.producer_execution.run_id,
      plan_version: base.producer_execution.plan_version,
      run_scope_digest: base.producer_execution.run_scope_digest,
      input_digest: base.producer_execution.input_digest,
      package_id: 'package-cover',
      package_version: 1,
      package_output_digest: digest,
      candidate_ref: CANDIDATE_REF,
      requested_snapshot_id: base.snapshot_id,
    });
    expect(coverAdoptionBaselineDigest(verified)).toBe(coverAdoptionBaselineDigest(base));
  });

  it('refuses an adoption of ANOTHER run, and refuses a moved baseline', () => {
    const base = baseline();
    const { digest } = promiseFacts();
    const common = {
      revisions: native.host.revisions,
      baseline: base,
      project_id: native.projectId,
      run_id: base.producer_execution.run_id,
      plan_version: base.producer_execution.plan_version,
      run_scope_digest: base.producer_execution.run_scope_digest,
      input_digest: base.producer_execution.input_digest,
      package_id: 'package-cover',
      package_version: 1,
      package_output_digest: digest,
      candidate_ref: CANDIDATE_REF,
      requested_snapshot_id: base.snapshot_id,
    };
    // Another run: the adoption is a different lineage, however identical the bytes are.
    const other = productRefusal(() => verifyCoverAdoptionAuthority({ ...common, run_id: 'run_of_another_lineage' }));
    expect(other.code).toBe('REVIEW_STALE');
    expect(other.message).toBe('The cover source was adopted by another run.');
    // Another scope, another input and another plan version are the same refusal.
    const scope = productRefusal(() => verifyCoverAdoptionAuthority({ ...common, run_scope_digest: 'd'.repeat(64) }));
    expect(scope.code).toBe('REVIEW_STALE');
    expect(scope.message).toBe('The cover source was adopted under another run scope.');
    const input = productRefusal(() => verifyCoverAdoptionAuthority({ ...common, input_digest: 'e'.repeat(64) }));
    expect(input.code).toBe('REVIEW_STALE');
    expect(input.message).toBe('The cover source was adopted against another run input.');
    const plan = productRefusal(() => verifyCoverAdoptionAuthority({ ...common, plan_version: 2 }));
    expect(plan.code).toBe('REVIEW_STALE');
    expect(plan.message).toBe('The cover source was adopted against another plan version.');
    // A baseline that moved: the adoption the package was reviewed against is not the
    // one that is current now.
    const moved = productRefusal(() => verifyCoverAdoptionAuthority({ ...common, baseline: { ...base, revision: base.revision + 1 } }));
    expect(moved.code).toBe('REVIEW_STALE');
    expect(moved.message).toBe('The adopted source moved while the cover was prepared.');
    // A package that promises another digest is not the package that was reviewed.
    const promise = productRefusal(() => verifyCoverAdoptionAuthority({ ...common, package_output_digest: 'f'.repeat(64) }));
    expect(promise.code).toBe('REVIEW_STALE');
    expect(promise.message).toBe('The cover review package does not promise the adopted source it was reviewed against.');
    // A request that names another snapshot is not this cover.
    const snapshot = productRefusal(() => verifyCoverAdoptionAuthority({ ...common, requested_snapshot_id: `snap_${'0'.repeat(32)}` }));
    expect(snapshot.code).toBe('REVIEW_STALE');
    expect(snapshot.message).toBe('The cover request names another snapshot than the adopted one.');
  });
});
