import { describe, expect, it } from 'vitest';
import { createHash, randomBytes } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import zlib from 'node:zlib';
import { createdProjectFixture } from './helpers/created-project-fixture.js';
import { ProductSqliteRepository } from '../../../src/host/agent-driven/product-sqlite-repository.js';
import { FIXED_PLAN, FIXED_PLAN_EXECUTION_DIGEST, canonicalDigest } from '../../../src/host/creative/digest.js';
import { executionProfile } from '../../../src/host/creative/execution-profile.js';
import { coverCandidateId, coverCandidateSetId } from '../../../src/host/media/cover-candidate-media.js';
import {
  projectCoverCandidateSetDigest,
  projectCoverCandidateSetDocument,
} from '../../../src/host/media/project-cover-adoption.js';
import type { ProjectCoverCandidate } from '../../../src/host/media/project-cover-candidate.js';
import type { LegacyRunScope, ReviewPackage, RunGate } from '../../../src/contracts/agent-driven-types.js';

/**
 * NL-010 封面候选读侧（A）在**同一真实 Gateway** 上的漂移与分层证据。
 *
 * 这一条链上没有任何替身：
 *
 *   - **真实 Host**（`createdProjectFixture`：真 SQLite、真 intake、真属主工程）；
 *   - **真实 Gateway**（真 `OpenFilmStudioGateway` + 真 `ControlledStudioAccess`，
 *     经真 `native-open` 与真 ticket exchange 取得独立的 UI cookie 与 CSRF proof）；
 *   - **真实生产读侧**（`CreationApplication` 的 `cover.candidate.read` 与既有
 *     review-media alias 上的 `cover_ref_*` 命名空间）。
 *
 * 被证明的四件事：
 *
 *   1. **读中撤闸门**（列举面）：闸门在**异步磁盘读之后**被撤下时，列举**拒绝**，
 *      不返回一个过期清单；属主在读后**又被问了一次**。
 *   2. **读中撤闸门**（字节面）：字节已经读进内存之后绑定才动时，媒体**被关闭**，
 *      响应里**没有一个 PNG 字节**。
 *   3. **分层保留**：同一有效可信 UI 会话点名另一工程 → 真实 Gateway **403**
 *      `ORIGIN_REJECTED`；只带 native cookie → **401** `UNAUTHORIZED`。两者都
 *      **没有进入 delegate**（以 delegate 自己的属主查询次数为证）。
 *   4. **回归**：一张**大于单块（一兆字节）**的合法图照旧完整交付；普通预览命名空间
 *      照旧在同一条 alias 上自己作答，不会被封面命名空间吞掉。
 *
 * 夹具只做**登记**：候选 PNG、候选集、包正文、review request 与那条运行都是夹具写进
 * 真 SQLite 的行——生产里还没有 `kind:'cover'` 的包发布者。**被核验的事实全部是生产
 * 代码读的**：authority.ref 重算正文摘要、磁盘清单重算每张 PNG 的摘要、私有读根逐级开链。
 *
 * **两个漂移用例各自有负控**（临时改动生产模块后立刻还原，字节以 SHA256 复核）：
 *   - 去掉列举面的「第二次持久读 + 绑定比对」→ 列举用例红（200 而不是 404）；
 *   - 去掉字节面的「字节读完之后重核绑定 + 关闭媒体」→ 字节用例红（200 而且把 PNG
 *     发了出去）。
 * 两次变异里另外三个用例都保持绿，所以红的正是被变异的那一条义务。
 */

const ASSET = 'asset-cover-source';
const SOURCE_SHA = '1'.repeat(64);
const LICENSE = { status: 'cleared' as const, label: 'Diagnostic fixture only', commercial_use: true };
const SOURCE = { kind: 'owned' as const, label: 'Diagnostic local source' };
const RUN_ID = 'run-cover-gateway';
const PACKAGE_ID = 'package-cover';
const NOW_ISO = '2026-12-09T00:00:00.000Z';
const INPUT_DIGEST = '2'.repeat(64);
const STYLE_REF = { id: 'style-ref', version: 1, sha256: '3'.repeat(64) };
const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/** A real PNG: the bytes on disk are a real image of the given size. */
function pngBytes(width: number, height: number): Buffer {
  const chunk = (type: string, data: Buffer): Buffer => {
    const length = Buffer.alloc(4);
    length.writeUInt32BE(data.length, 0);
    const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(zlib.crc32(body), 0);
    return Buffer.concat([length, body, crc]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  header[9] = 2;
  const stride = width * 3 + 1;
  // Random pixels: the image does not compress, so a big one is really bigger than a
  // single read block and the bounded reads of the transport are really exercised.
  const raw = randomBytes(stride * height);
  for (let y = 0; y < height; y += 1) raw[y * stride] = 0;
  return Buffer.concat([
    PNG_MAGIC,
    chunk('IHDR', header),
    chunk('IDAT', zlib.deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

function candidateOf(
  projectId: string,
  setId: string,
  frameIndex: number,
  bytes: Buffer,
): ProjectCoverCandidate {
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  return {
    cover_id: coverCandidateId(projectId, ASSET, frameIndex, sha256),
    candidate_set_id: setId,
    project_id: projectId,
    source_asset_id: ASSET,
    source_sha256: SOURCE_SHA,
    frame_index: frameIndex,
    relative_path: `${projectId}/${setId}/cover-${frameIndex}.png`,
    media_type: 'image/png',
    sha256,
    bytes: bytes.length,
    width: 160,
    height: 90,
    source: SOURCE,
    license: LICENSE,
    rights_ref: 'rights_cover',
  };
}

/** The descriptor the listing face answers with. */
interface Descriptor {
  readonly format: string;
  readonly project_id: string;
  readonly run_id: string;
  readonly package_id: string;
  readonly package_version: number;
  readonly package_digest: string;
  readonly candidate_set_id: string;
  readonly candidate_set_digest: string;
  readonly covers: readonly {
    readonly cover_id: string;
    readonly frame_index: number;
    readonly bytes: number;
    readonly sha256: string;
    readonly ref: string;
  }[];
}

interface Session {
  readonly origin: string;
  readonly uiCookie: string;
  readonly csrf: string;
  readonly nativeCookie: string;
  readonly call: (operation: string, input: unknown) => Promise<Response>;
  readonly media: (ref: string) => Promise<Response>;
  /** The same call, but with another credential: the native cookie alone. */
  readonly callAsNative: (operation: string, input: unknown) => Promise<Response>;
}

interface Fixture {
  readonly projectId: string;
  readonly repository: ProductSqliteRepository;
  readonly app: { readonly creation: unknown };
  readonly session: () => Promise<Session>;
  readonly close: () => Promise<void>;
}

/**
 * The real Host, with the cover facts registered in its real SQLite.
 *
 * The rows are the ones the production reader reads: a legacy run whose cover gate
 * points at a pending cover package, that package's `review_request`, the package's own
 * immutable `artifact_version` and the candidate set's own immutable `artifact_version`
 * — the set is named BY REFERENCE by the package's preview part.
 */
async function fixture(): Promise<Fixture> {
  const created = await createdProjectFixture({});
  const projectId = created.projectId;
  // The read root the Host actually uses: `createdRoot + '-cover-candidates'`.
  const readRoot = join(created.root, 'projects-cover-candidates');
  const repository = new ProductSqliteRepository(created.host.revisions);
  const setId = coverCandidateSetId(projectId, ASSET, SOURCE_SHA, [3, 11]);
  const small = pngBytes(8, 4);
  const large = pngBytes(768, 768);
  const candidates = [
    candidateOf(projectId, setId, 3, small),
    candidateOf(projectId, setId, 11, large),
  ];

  // THE DISK: the private read root, the set's own directory, the manifest and the
  // two real PNGs.
  const directory = join(readRoot, projectId, setId);
  await mkdir(directory, { recursive: true, mode: 0o700 });
  await writeFile(join(readRoot, candidates[0]!.relative_path), small, { mode: 0o600 });
  await writeFile(join(readRoot, candidates[1]!.relative_path), large, { mode: 0o600 });
  await writeFile(
    join(directory, 'covers.json'),
    `${JSON.stringify({
      format: 'narralens.cover-candidates@1',
      project_id: projectId,
      asset_id: ASSET,
      source_sha256: SOURCE_SHA,
      set_id: setId,
      compiled_at: NOW_ISO,
      covers: candidates.map((candidate) => ({
        cover_id: candidate.cover_id,
        project_id: candidate.project_id,
        asset_id: ASSET,
        frame_index: candidate.frame_index,
        media_type: candidate.media_type,
        sha256: candidate.sha256,
        bytes: candidate.bytes,
        width: candidate.width,
        height: candidate.height,
        relative_path: candidate.relative_path,
        source: candidate.source,
        license: candidate.license,
        rights_ref: candidate.rights_ref,
      })),
    })}\n`,
    { mode: 0o600 },
  );

  // THE DURABLE FACTS.
  const setDocument = projectCoverCandidateSetDocument(candidates);
  const setDigest = projectCoverCandidateSetDigest(candidates);
  const packageDocument: ReviewPackage = {
    project_id: projectId,
    run_id: RUN_ID,
    plan_version: 1,
    package_id: PACKAGE_ID,
    version: 1,
    kind: 'cover',
    chapter_id: null,
    input_digest: INPUT_DIGEST,
    output_digest: '6'.repeat(64),
    quality_digest: '7'.repeat(64),
    parts: [
      { kind: 'preview', artifact_ref: { id: setId, version: 1, sha256: setDigest }, download_ref: null },
    ],
    source_shot_ids: ['shot-1'],
    selection_reason: '封面候选',
    allowed_choices: ['accept', 'changes_requested', 'reject'],
    impact: null,
    reuse_of_package_id: null,
    review_url: `/workbench/projects/${projectId}/reviews/${PACKAGE_ID}`,
    state: 'pending',
  };
  const packageDigest = canonicalDigest(packageDocument);
  const scope: LegacyRunScope = {
    project_id: projectId,
    run_id: RUN_ID,
    plan_version: 1,
    template_id: 'local-short-film',
    template_version: 1,
    execution_digest: FIXED_PLAN_EXECUTION_DIGEST,
    input_digest: INPUT_DIGEST,
    content_type: 'short_film',
    style_ref: STYLE_REF,
    capability_fingerprint: '4'.repeat(64),
    allowed_actions: ['clip.prepare', 'snapshot.render', 'qc.inspect', 'delivery.package'],
    allow_paid: false,
    allow_external_write: false,
    allow_runtime_mutation: false,
  };
  const scopeDigest = canonicalDigest(scope);
  const gate = (
    kind: RunGate['kind'],
    state: RunGate['state'],
    reviewPackageId: string | null,
    reason: string,
  ): RunGate => ({
    gate_id: `gate-${kind}`,
    kind,
    state,
    chapter_id: null,
    review_package_id: reviewPackageId,
    decision_id: null,
    input_digest: INPUT_DIGEST,
    output_digest: state === 'accepted' ? '5'.repeat(64) : null,
    reuse_of_gate_id: null,
    reason,
  });
  const gates: RunGate[] = [
    gate('definition', 'accepted', null, 'accepted'),
    gate('sample', 'accepted', null, 'accepted'),
    gate('first_chapter', 'accepted', null, 'accepted'),
    gate('chapter_pack', 'accepted', null, 'accepted'),
    gate('cover', 'pending', PACKAGE_ID, 'waiting_for_decision'),
    gate('qc', 'pending', null, 'not_started'),
    gate('adoption', 'pending', null, 'not_started'),
  ];
  await repository.transaction((tx) => {
    tx.put('template_version', { template_id: 'local-short-film', version: 1 }, {
      template_id: 'local-short-film',
      version: 1,
      parent_version: null,
      execution_digest: FIXED_PLAN_EXECUTION_DIGEST,
      capability_id: 'clip.prepare',
      capability_version: '1',
      definition_json: executionProfile('local-short-film').workflow,
      created_at: NOW_ISO,
    });
    tx.put('run', { project_id: projectId, run_id: RUN_ID }, {
      project_id: projectId,
      run_id: RUN_ID,
      run_scope_digest: scopeDigest,
      template_id: 'local-short-film',
      template_version: 1,
      current_plan_version: 1,
      state: 'waiting_user',
      scope_json: scope,
      checkpoint_json: {
        workflow_revision: 5,
        observed_at: NOW_ISO,
        gates,
        attempts: [],
        review_packages: [{
          package_id: PACKAGE_ID,
          version: 1,
          kind: 'cover',
          chapter_id: null,
          input_digest: INPUT_DIGEST,
          output_digest: '6'.repeat(64),
          quality_digest: '7'.repeat(64),
          state: 'pending',
          reuse_of_package_id: null,
          reuse_of_gate_id: null,
          step_id: 'cover',
          attempt: 1,
        }],
      },
      created_at: NOW_ISO,
    });
    tx.put('plan_version', { project_id: projectId, run_id: RUN_ID, plan_version: 1 }, {
      project_id: projectId,
      run_id: RUN_ID,
      plan_version: 1,
      run_scope_digest: scopeDigest,
      input_digest: INPUT_DIGEST,
      plan_json: FIXED_PLAN,
      created_at: NOW_ISO,
    });
    tx.put('artifact_version', { project_id: projectId, artifact_id: setId, version: 1 }, {
      project_id: projectId,
      artifact_id: setId,
      version: 1,
      kind: 'cover',
      schema_version: 1,
      input_digest: INPUT_DIGEST,
      content_digest: setDigest,
      content_json: setDocument,
      input_refs_json: [],
      created_at: NOW_ISO,
    });
    tx.put('artifact_version', { project_id: projectId, artifact_id: PACKAGE_ID, version: 1 }, {
      project_id: projectId,
      artifact_id: PACKAGE_ID,
      version: 1,
      kind: 'cover',
      schema_version: 1,
      input_digest: INPUT_DIGEST,
      content_digest: packageDigest,
      content_json: packageDocument,
      input_refs_json: [{ id: setId, version: 1, sha256: setDigest }],
      created_at: NOW_ISO,
    });
    tx.put('review_request', { project_id: projectId, run_id: RUN_ID, review_id: PACKAGE_ID }, {
      project_id: projectId,
      run_id: RUN_ID,
      review_id: PACKAGE_ID,
      plan_version: 1,
      run_scope_digest: scopeDigest,
      gate: 'cover',
      artifact_id: PACKAGE_ID,
      artifact_version: 1,
      input_digest: INPUT_DIGEST,
      package_digest: packageDigest,
      state: 'pending',
      reuse_review_id: null,
      created_at: NOW_ISO,
    });
  });

  const session = async (): Promise<Session> => {
    const opened = await created.request(`/api/ui/v1/projects/${projectId}/native-open`, {}, true);
    expect(opened.status).toBe(200);
    const entry = new URL((await opened.json() as { url: string }).url);
    const exchanged = await fetch(`${entry.origin}/narralens/session/exchange`, {
      method: 'POST',
      headers: { Origin: entry.origin, 'Content-Type': 'application/json' },
      body: JSON.stringify({ ticket: entry.hash.slice('#native_ticket='.length) }),
    });
    expect(exchanged.status).toBe(200);
    const grant = await exchanged.json() as { ui?: { csrf: string } };
    expect(grant.ui).toBeDefined();
    const cookies = exchanged.headers.getSetCookie();
    const uiCookie = cookies.find((value) => /^narralens_ui_[0-9a-f]+=/.test(value))!.split(';')[0]!;
    const nativeCookie = cookies.find((value) => /^narralens_native_[0-9a-f]+=/.test(value))!.split(';')[0]!;
    const envelope = (operation: string, input: unknown): string =>
      JSON.stringify({ surface: 'workbench.v1', operation, input });
    const call = (operation: string, input: unknown): Promise<Response> =>
      fetch(`${entry.origin}/narralens/api/ui/call`, {
        method: 'POST',
        headers: {
          Origin: entry.origin,
          Cookie: uiCookie,
          'X-Narralens-Workbench-CSRF': grant.ui!.csrf,
          'Content-Type': 'application/json',
        },
        body: envelope(operation, input),
      });
    const callAsNative = (operation: string, input: unknown): Promise<Response> =>
      fetch(`${entry.origin}/narralens/api/ui/call`, {
        method: 'POST',
        headers: {
          Origin: entry.origin,
          Cookie: nativeCookie,
          'Content-Type': 'application/json',
        },
        body: envelope(operation, input),
      });
    const media = (ref: string): Promise<Response> =>
      fetch(`${entry.origin}/narralens/api/ui/review-media/${ref}`, {
        headers: {
          Origin: entry.origin,
          Cookie: uiCookie,
          'X-Narralens-Workbench-CSRF': grant.ui!.csrf,
        },
      });
    return { origin: entry.origin, uiCookie, csrf: grant.ui!.csrf, nativeCookie, call, callAsNative, media };
  };

  return {
    projectId,
    repository,
    app: created.app,
    session,
    close: async () => { await created.close(); },
  };
}

/**
 * Withdraw the cover gate **in the middle of a read**.
 *
 * The write is committed synchronously by the repository's own transaction, so the gate
 * is gone before the caller's next read — the drift lands exactly between the durable
 * read and the read that follows the asynchronous disk read.
 */
function withdrawCoverGate(f: Fixture): void {
  void f.repository.transaction((tx) => {
    const run = tx.get('run', { project_id: f.projectId, run_id: RUN_ID });
    if (run === null) throw new Error('The fixture run is missing.');
    const gates = run.checkpoint_json.gates.filter((gate) => gate.kind !== 'cover');
    tx.put('run', { project_id: f.projectId, run_id: RUN_ID }, {
      ...run,
      checkpoint_json: { ...run.checkpoint_json, gates },
    });
  });
}

/**
 * Count the delegate's own ownership checks, and withdraw the gate on the Nth one.
 *
 * The ownership check is the one the production reader asks again after every
 * asynchronous read, so the Nth call is a precise point in the real chain: the first
 * is before the durable read, the second after the disk read of the listing, the
 * third after the bytes of the media have been read.
 */
function driftOnOwnershipCheck(f: Fixture, nth: number): { readonly calls: () => number } {
  const creation = f.app.creation as { ownsProject: (project: string, principal: string) => boolean };
  const original = creation.ownsProject.bind(creation);
  let calls = 0;
  creation.ownsProject = (project: string, principal: string): boolean => {
    calls += 1;
    const owned = original(project, principal);
    if (calls === nth) withdrawCoverGate(f);
    return owned;
  };
  return { calls: () => calls };
}

/**
 * Count the delegate's own ownership checks, without changing anything.
 *
 * The count is the evidence that a request was refused **at the access layer**: a
 * refusal that never reaches the delegate never asks it anything.
 */
function countOwnershipChecks(f: Fixture): { readonly calls: () => number } {
  const creation = f.app.creation as { ownsProject: (project: string, principal: string) => boolean };
  const original = creation.ownsProject.bind(creation);
  let calls = 0;
  creation.ownsProject = (project: string, principal: string): boolean => {
    calls += 1;
    return original(project, principal);
  };
  return { calls: () => calls };
}

describe('the cover candidate read side on the same real Gateway', () => {
  it('lists the candidates of the current cover package and serves their bytes', async () => {
    const f = await fixture();
    try {
      const session = await f.session();
      const listed = await session.call('cover.candidate.read', {
        run_id: RUN_ID, package_id: PACKAGE_ID, package_version: 1,
      });
      expect(listed.status).toBe(200);
      const descriptor = await listed.json() as Descriptor;
      expect(descriptor.project_id).toBe(f.projectId);
      expect(descriptor.run_id).toBe(RUN_ID);
      expect(descriptor.package_id).toBe(PACKAGE_ID);
      expect(descriptor.covers).toHaveLength(2);
      const small = descriptor.covers.find((cover) => cover.frame_index === 3)!;
      const large = descriptor.covers.find((cover) => cover.frame_index === 11)!;
      expect(small.ref.startsWith('cover_ref_')).toBe(true);

      const bytes = await session.media(small.ref);
      expect(bytes.status).toBe(200);
      expect(bytes.headers.get('content-type')).toBe('image/png');
      expect(bytes.headers.get('etag')).toBe(`"${small.sha256}"`);
      expect(bytes.headers.get('content-length')).toBe(String(small.bytes));
      const body = Buffer.from(await bytes.arrayBuffer());
      expect(createHash('sha256').update(body).digest('hex')).toBe(small.sha256);
      expect(body.subarray(0, 8)).toEqual(PNG_MAGIC);

      // A legitimate image that is LARGER than one read block is still served whole.
      expect(large.bytes).toBeGreaterThan(1024 * 1024);
      const big = await session.media(large.ref);
      expect(big.status).toBe(200);
      expect(big.headers.get('content-length')).toBe(String(large.bytes));
      const bigBody = Buffer.from(await big.arrayBuffer());
      expect(bigBody.length).toBe(large.bytes);
      expect(createHash('sha256').update(bigBody).digest('hex')).toBe(large.sha256);
      expect(bigBody.subarray(0, 8)).toEqual(PNG_MAGIC);

      // The ordinary preview namespace answers on the SAME alias and does not fall into
      // the cover branch: a preview reference that names nothing is refused there, and
      // it never answers with the cover's bytes.
      const preview = await session.media('dl_not_a_preview_object');
      expect(preview.status).not.toBe(200);
      const previewBody = Buffer.from(await preview.arrayBuffer());
      expect(previewBody.subarray(0, 8)).not.toEqual(PNG_MAGIC);
      expect(previewBody.includes(Buffer.from(large.sha256, 'hex'))).toBe(false);
    } finally {
      await f.close();
    }
  }, 180000);

  it('refuses the listing when the cover gate is withdrawn during the read', async () => {
    const f = await fixture();
    try {
      const session = await f.session();
      const drift = driftOnOwnershipCheck(f, 2);
      const listed = await session.call('cover.candidate.read', {
        run_id: RUN_ID, package_id: PACKAGE_ID, package_version: 1,
      });
      // The answer is a refusal, never a listing.
      expect(listed.status).toBe(404);
      const text = await listed.text();
      expect((JSON.parse(text) as { code: string }).code).toBe('NOT_FOUND');
      expect(text).not.toContain('cover_ref_');
      // The ownership is asked once before the durable read and once after the
      // asynchronous disk read: the gate is withdrawn exactly in between.
      expect(drift.calls()).toBe(2);
    } finally {
      await f.close();
    }
  }, 180000);

  it('closes the media it already opened when the binding moves after the bytes were read', async () => {
    const f = await fixture();
    try {
      const session = await f.session();
      const listed = await session.call('cover.candidate.read', {
        run_id: RUN_ID, package_id: PACKAGE_ID, package_version: 1,
      });
      const descriptor = await listed.json() as Descriptor;
      const small = descriptor.covers.find((cover) => cover.frame_index === 3)!;
      // The third ownership check is the one the byte face asks AFTER it has read the
      // bytes: the gate is withdrawn exactly there.
      const drift = driftOnOwnershipCheck(f, 3);
      const bytes = await session.media(small.ref);
      expect(bytes.status).toBe(503);
      const body = Buffer.from(await bytes.arrayBuffer());
      // Not one byte of the PNG was delivered.
      expect(body.subarray(0, 8)).not.toEqual(PNG_MAGIC);
      expect(body.includes(Buffer.from(small.sha256, 'hex'))).toBe(false);
      expect(drift.calls()).toBe(3);
    } finally {
      await f.close();
    }
  }, 180000);

  it('keeps the access layers: another project is 403 and a native-only caller is 401', async () => {
    const f = await fixture();
    try {
      const session = await f.session();
      const counted = countOwnershipChecks(f);
      // A valid trusted UI session that names ANOTHER project in the body: the Gateway
      // refuses it before the delegate is entered.
      const crossProject = await session.call('cover.candidate.read', {
        run_id: RUN_ID, package_id: PACKAGE_ID, package_version: 1, project_id: 'another-project',
      });
      expect(crossProject.status).toBe(403);
      expect((await crossProject.json() as { code: string }).code).toBe('ORIGIN_REJECTED');
      // The native cookie alone is not a UI credential: the listing is refused.
      const nativeOnly = await session.callAsNative('cover.candidate.read', {
        run_id: RUN_ID, package_id: PACKAGE_ID, package_version: 1,
      });
      expect(nativeOnly.status).toBe(401);
      expect((await nativeOnly.json() as { code: string }).code).toBe('UNAUTHORIZED');
      // Neither of them entered the delegate: its own ownership check never ran.
      expect(counted.calls()).toBe(0);
      // THE CONTROL: the very same session, with the very same body and no other
      // project in it, IS admitted and does reach the delegate. So the two refusals
      // above are the access layer's own verdicts, not an unreachable delegate.
      const admitted = await session.call('cover.candidate.read', {
        run_id: RUN_ID, package_id: PACKAGE_ID, package_version: 1,
      });
      expect(admitted.status).toBe(200);
      expect(counted.calls()).toBeGreaterThan(0);
    } finally {
      await f.close();
    }
  }, 180000);
});
