import { beforeAll, afterAll, it, expect } from 'vitest';
import { mkdtemp, rm, readFile, writeFile, mkdir, readdir, stat } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { NarralensHost } from '../../../src/host/server.js';
import { ProjectCatalog } from '../../../src/host/projects/project-catalog.js';
import { CreationApplication } from '../../../src/host/agent-driven/creation-application.js';
import { createTrustedCallerContext } from '../../../src/host/creative/trusted-context.js';
import { styleDigest } from '../../../src/host/creative/digest.js';
import {
  NARRATION_CANDIDATE_DIRECTORY,
  narrationCandidateRelativePath,
} from '../../../src/host/media/narration-candidate-path.js';
import type { IntakePut, Intake, Decision, JobReceipt } from '../../../src/contracts/agent-driven-types.js';

/**
 * Which project a generated narration candidate belongs to.
 *
 * Every byte here is a temp WAV in a temp source root, every fact is a temp SQLite. No
 * narration provider, no browser, no render: the candidate files are planted where the
 * Host's own publisher would have put them, and the existing local-material entry is
 * asked to enumerate and register them.
 *
 * `owner` owns BOTH project A and project B, so a cross-project refusal here is not an
 * ownership refusal; `other` owns project C, which is the different-principal case.
 */

const vendorRoot = '/mnt/c/workspace/videoworkline/Narralens-openfilm-m1b/vendor/openfilm';
const sha256 = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');

/** One real, decodable mono 16-bit PCM WAV. */
function wav(seconds: number, frequency: number, sampleRate = 48000): Buffer {
  const samples = Math.max(1, Math.round(seconds * sampleRate));
  const data = Buffer.alloc(samples * 2);
  for (let index = 0; index < samples; index += 1)
    data.writeInt16LE(Math.round(12000 * Math.sin((2 * Math.PI * frequency * index) / sampleRate)), index * 2);
  const header = Buffer.alloc(44);
  header.write('RIFF', 0, 'ascii');
  header.writeUInt32LE(36 + data.length, 4);
  header.write('WAVE', 8, 'ascii');
  header.write('fmt ', 12, 'ascii');
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(sampleRate * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36, 'ascii');
  header.writeUInt32LE(data.length, 40);
  return Buffer.concat([header, data]);
}

interface Fixture {
  readonly root: string;
  readonly sourceRoot: string;
  readonly storageRoot: string;
  readonly host: NarralensHost;
  readonly app: CreationApplication;
  readonly a: string;
  readonly b: string;
  readonly c: string;
  readonly shared: { readonly path: string; readonly sha256: string; readonly bytes: Buffer };
  readonly candidateA: { readonly path: string; readonly sha256: string; readonly bytes: Buffer };
  readonly candidateB: { readonly path: string; readonly sha256: string; readonly bytes: Buffer };
  readonly candidateC: { readonly path: string; readonly sha256: string; readonly bytes: Buffer };
  readonly legacy: { readonly path: string; readonly sha256: string; readonly bytes: Buffer };
  readonly bulkPaths: readonly string[];
  readonly ui: ReturnType<typeof createTrustedCallerContext>;
  readonly otherUi: ReturnType<typeof createTrustedCallerContext>;
  readonly request: (path: string, body?: unknown, session?: { principal?: 'owner' | 'other'; ui?: boolean }) => Promise<Response>;
  readonly close: () => Promise<void>;
}

let f: Fixture;

beforeAll(async () => {
  const root = await mkdtemp(join(tmpdir(), 'narralens-candidate-scope-'));
  const sourceRoot = join(root, 'input'), storageRoot = join(root, 'prepared-assets');
  await mkdir(sourceRoot, { recursive: true });
  let app!: CreationApplication;
  const host = new NarralensHost({
    catalog: new ProjectCatalog(new Map()),
    dbPath: join(root, 'host.sqlite'),
    snapshotsRoot: join(root, 'snapshots'),
    adoptionStagingRoot: join(root, 'stage'),
    migrationsRoot: join(root, 'migrations'),
    derivedRoot: join(root, 'derived'),
    openFilmVendorRoot: vendorRoot,
    agentApplication: (instance) => (app = new CreationApplication(instance, {
      createdRoot: join(root, 'projects'),
      vendorRoot,
      worker: { pollMs: 10 },
      localAssets: { sourceRoot, storageRoot },
    })),
  });
  await host.listen(0);
  const tokens = new Map<string, { owner: { token: string }; human: { token: string; csrf: string | null } }>();
  for (const principal of ['owner', 'other']) {
    const owner = app.auth.issue({ principal_id: principal, channel: 'authenticated', expires_at: Date.now() + 600000 });
    const human = app.auth.issue({ principal_id: principal, channel: 'trusted_ui', expires_at: Date.now() + 600000 });
    tokens.set(principal, { owner, human });
  }
  const request = (path: string, body?: unknown, session: { principal?: 'owner' | 'other'; ui?: boolean } = {}) => {
    const credential = tokens.get(session.principal ?? 'owner')!;
    const headers: Record<string, string> = { Origin: host.origin };
    if (session.ui) {
      headers.Cookie = `${app.auth.cookieName}=${credential.human.token}`;
      headers['X-Narralens-CSRF'] = credential.human.csrf!;
    } else headers.Authorization = `Bearer ${credential.owner.token}`;
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    return fetch(host.origin + path, {
      method: body === undefined ? 'GET' : 'POST',
      headers,
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  };
  const vectors = JSON.parse(readFileSync('docs/agent-driven-v1/cp-a0/contract-vectors.json', 'utf8')) as { vectors: { id: string; value: unknown }[] };
  const template = vectors.vectors.find((vector) => vector.id === 'definition:IntakePut:valid')!.value as IntakePut;
  const createProject = async (principal: 'owner' | 'other', tag: string): Promise<string> => {
    const input = structuredClone(template);
    input.meta.idempotency_key = `${tag}-intake`;
    input.meta.correlation_id = `${tag}-intake`;
    input.intake_id = null;
    input.base_version = 0;
    input.brief.local_asset_ids = [];
    input.brief.narration_asset_id = null;
    input.brief.content_brief.material_strategy.asset_ids = [];
    input.brief.content_brief.material_strategy.narration_asset_id = null;
    input.brief.content_brief.material_strategy.rights_refs = [];
    input.brief.content_brief.script_ref = null;
    input.brief.content_brief.style.style_digest = styleDigest(input.brief.content_brief.style);
    const saved = await request('/api/agent/v1/intakes', input, { principal });
    expect(saved.status).toBe(200);
    const intake = (await saved.json()) as Intake;
    const confirmed = await request(`/api/agent/v1/intakes/${intake.intake_id}/decision`, {
      meta: { idempotency_key: `${tag}-confirm`, correlation_id: `${tag}-confirm` },
      intake_version: 1,
      brief_sha256: intake.brief_sha256,
      choice: 'confirm_brief',
    }, { principal, ui: true });
    expect(confirmed.status).toBe(200);
    const decision = (await confirmed.json()) as Decision;
    const created = await request('/api/agent/v1/projects', {
      meta: { idempotency_key: `${tag}-create`, correlation_id: `${tag}-create` },
      intake_id: intake.intake_id,
      intake_version: 1,
      decision_id: decision.decision_id,
    }, { principal });
    expect(created.status).toBe(202);
    let job = (await created.json()) as JobReceipt;
    const until = Date.now() + 60000;
    while (Date.now() < until && job.state !== 'succeeded') {
      const response = await request(`/api/agent/v1/projects/${job.project_id}/jobs/${job.job_id}`, undefined, { principal });
      if (response.status !== 200) throw new Error(`job poll ${response.status}: ${await response.text()} (project=${job.project_id} job=${job.job_id} tag=${tag})`);
      job = (await response.json()) as JobReceipt;
      if (['failed', 'cancelled', 'attention'].includes(job.state)) throw new Error(`Project creation failed: ${job.state}`);
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    expect(job.state).toBe('succeeded');
    return job.project_id!;
  };
  const a = await createProject('owner', 'proj-a');
  const b = await createProject('owner', 'proj-b');
  const c = await createProject('other', 'proj-c');
  expect(new Set([a, b, c]).size).toBe(3);

  const plant = async (relative: string, bytes: Buffer) => {
    const absolute = join(sourceRoot, relative);
    await mkdir(join(absolute, '..'), { recursive: true });
    await writeFile(absolute, bytes);
    return { path: relative, sha256: sha256(bytes), bytes };
  };
  const shared = await plant('shared-a.wav', wav(1, 440));
  const candidateA = await plant(narrationCandidateRelativePath(a, sha256(wav(1, 300))), wav(1, 300));
  const candidateB = await plant(narrationCandidateRelativePath(b, sha256(wav(1, 500))), wav(1, 500));
  const candidateC = await plant(narrationCandidateRelativePath(c, sha256(wav(1, 700))), wav(1, 700));
  // The pre-partition layout, exactly where the old publisher put it.
  const legacyBytes = wav(1, 900);
  const legacy = await plant(`${NARRATION_CANDIDATE_DIRECTORY}/narration-${sha256(legacyBytes)}.wav`, legacyBytes);
  // A foreign partition large enough to spend a whole listing quota on its own.
  const bulkPaths: string[] = [];
  for (let index = 0; index < 300; index += 1) {
    const bytes = wav(0.05, 200 + index);
    const planted = await plant(narrationCandidateRelativePath(c, sha256(bytes)), bytes);
    bulkPaths.push(planted.path);
  }
  const ui = createTrustedCallerContext({ principal_id: 'owner', channel: 'trusted_ui', source: 'trusted_ui', session_ref: 'real-test-ui' });
  const otherUi = createTrustedCallerContext({ principal_id: 'other', channel: 'trusted_ui', source: 'trusted_ui', session_ref: 'other-test-ui' });
  f = {
    root, sourceRoot, storageRoot, host, app, a, b, c, shared, candidateA, candidateB, candidateC, legacy, bulkPaths, ui, otherUi, request,
    close: async () => { await host.close(); await rm(root, { recursive: true, force: true }); },
  };
}, 240000);

afterAll(async () => { await f?.close(); });

const listNames = async (project: string, principal: 'owner' | 'other') => {
  const items: { candidate_id: string; display_name: string }[] = [];
  let cursor: string | null = null, pages = 0;
  do {
    const query = cursor === null ? '?limit=64' : `?limit=64&cursor=${encodeURIComponent(cursor)}`;
    const response = await f.request(`/api/ui/v1/projects/${project}/local-source-files${query}`, undefined, { principal, ui: true });
    expect(response.status).toBe(200);
    const body = (await response.json()) as { items: { candidate_id: string; display_name: string }[]; cursor_next: string | null };
    items.push(...body.items);
    cursor = body.cursor_next;
    pages += 1;
  } while (cursor !== null && pages < 16);
  expect(cursor).toBeNull();
  return { names: items.map((item) => item.display_name).sort(), items };
};

const declaration = (project: string, candidateId: string, key: string) => ({
  meta: { idempotency_key: key, correlation_id: key },
  project_id: project,
  candidate_id: candidateId,
  source: { kind: 'generated', label: 'Host-generated narration candidate, temp fixture', uri: null },
  license: { status: 'cleared', label: 'Test-owned synthetic fixture', commercial_use: true },
  recording_origin: 'synthetic',
});

it('enumerates a narration candidate only for the project that owns it, and never the pre-partition file', async () => {
  const nameOf = (path: string) => path.slice(path.lastIndexOf('/') + 1);
  const forA = await listNames(f.a, 'owner');
  const forB = await listNames(f.b, 'owner');
  const forC = await listNames(f.c, 'other');
  // Shared material keeps its existing semantics: every project still sees it.
  expect(forA.names).toContain(nameOf(f.shared.path));
  expect(forB.names).toContain(nameOf(f.shared.path));
  // Project C owns 301 candidates of its own, which is more than the 256 entry budget
  // of one listing; the shared file is still enumerated for it at the registry.
  const enumeratedForC = await f.app.localAssets!.listSourceFiles(f.c, 4096);
  expect(enumeratedForC.map((file) => file.relative_path)).toContain(f.shared.path);
  // A candidate belongs to exactly one project, even for a principal who owns both.
  expect(forA.names).toContain(nameOf(f.candidateA.path));
  expect(forA.names).not.toContain(nameOf(f.candidateB.path));
  expect(forA.names).not.toContain(nameOf(f.candidateC.path));
  expect(forB.names).toContain(nameOf(f.candidateB.path));
  expect(forB.names).not.toContain(nameOf(f.candidateA.path));
  expect(forB.names).not.toContain(nameOf(f.candidateC.path));
  // A different principal sees its own candidate and nothing of the other two projects.
  expect(forC.names).toContain(nameOf(f.candidateC.path));
  expect(forC.names).not.toContain(nameOf(f.candidateA.path));
  expect(forC.names).not.toContain(nameOf(f.candidateB.path));
  // The pre-partition file is in nobody's scope.
  for (const listing of [forA, forB, forC]) expect(listing.names).not.toContain(nameOf(f.legacy.path));
}, 120000);

it('spends no listing quota on another project partition', async () => {
  // Without the scope filter the reserved directory is walked before the shared file
  // and the 300 foreign candidates fill the whole 256 entry budget.
  expect(f.bulkPaths.length).toBe(300);
  const files = await f.app.localAssets!.listSourceFiles(f.a, 256);
  expect(files.map((file) => file.relative_path).sort()).toEqual([f.candidateA.path, f.shared.path].sort());
  const listing = await listNames(f.a, 'owner');
  expect(listing.names).toEqual([f.candidateA.path.slice(f.candidateA.path.lastIndexOf('/') + 1), 'shared-a.wav'].sort());
}, 120000);

it('refuses a source candidate id that is replayed against another project', async () => {
  const forA = await listNames(f.a, 'owner');
  const issued = forA.items.find((item) => item.display_name === f.candidateA.path.slice(f.candidateA.path.lastIndexOf('/') + 1))!;
  expect(issued).toBeDefined();
  // Same principal, other project: the credential names a path that project does not own.
  const samePrincipal = await f.request(`/api/ui/v1/projects/${f.b}/local-assets`, declaration(f.b, issued.candidate_id, 'reuse-same-principal'), { principal: 'owner', ui: true });
  expect(samePrincipal.status).toBe(404);
  // A different principal cannot consume it either.
  const otherPrincipal = await f.request(`/api/ui/v1/projects/${f.c}/local-assets`, declaration(f.c, issued.candidate_id, 'reuse-other-principal'), { principal: 'other', ui: true });
  expect(otherPrincipal.status).toBe(404);
  // The credential was never consumed, and nothing was registered anywhere.
  expect(f.app.localAssets!.list(f.a, f.ui)).toEqual([]);
  expect(f.app.localAssets!.list(f.b, f.ui)).toEqual([]);
  expect(f.app.localAssets!.list(f.c, f.otherUi)).toEqual([]);
}, 120000);

it('refuses a foreign or pre-partition path at the registry itself, before any byte is read', async () => {
  const registry = f.app.localAssets!;
  const input = (project: string, relativePath: string, key: string) => ({
    project_id: project,
    idempotency_key: key,
    relative_path: relativePath,
    expected_sha256: f.candidateB.sha256,
    kind: 'audio' as const,
    source: { kind: 'generated' as const, label: 'Direct registry attempt, temp fixture' },
    license: { status: 'cleared' as const, label: 'Test-owned synthetic fixture', commercial_use: true },
    recording_origin: 'synthetic' as const,
    attestation_ref: 'scope-fixture',
  });
  // The project that owns the path is the only one that may reach it.
  await expect(registry.hashSourceFile(f.a, f.candidateB.path, 'any-identity')).rejects.toMatchObject({ code: 'NOT_FOUND' });
  await expect(registry.hashSourceFile(f.b, f.legacy.path, 'any-identity')).rejects.toMatchObject({ code: 'NOT_FOUND' });
  await expect(registry.import(input(f.a, f.candidateB.path, 'foreign-import'), f.ui)).rejects.toMatchObject({ code: 'NOT_FOUND' });
  await expect(registry.import(input(f.a, f.candidateC.path, 'foreign-import-c'), f.ui)).rejects.toMatchObject({ code: 'NOT_FOUND' });
  await expect(registry.import(input(f.b, f.candidateA.path, 'foreign-import-a'), f.ui)).rejects.toMatchObject({ code: 'NOT_FOUND' });
  await expect(registry.import(input(f.c, f.candidateA.path, 'foreign-import-other'), f.otherUi)).rejects.toMatchObject({ code: 'NOT_FOUND' });
  // The pre-partition file is refused for every project, including the one that owns
  // the reserved directory partition it would otherwise belong to.
  await expect(registry.import(input(f.a, f.legacy.path, 'legacy-import-a'), f.ui)).rejects.toMatchObject({ code: 'NOT_FOUND' });
  await expect(registry.import(input(f.b, f.legacy.path, 'legacy-import-b'), f.ui)).rejects.toMatchObject({ code: 'NOT_FOUND' });
  expect(f.host.revisions.compose((db) => Number(db.prepare('SELECT count(*) AS n FROM created_local_asset').get()?.n))).toBe(0);
  expect(await readdir(join(f.storageRoot, 'staging'))).toEqual([]);
}, 120000);

it('registers the owning project candidate with its own digest and leaves the source snapshot untouched', async () => {
  const author = join(f.root, 'projects', f.a, 'source', 'film.html');
  const snapshot = f.host.snapshots.snapshotRoot(f.a, f.host.revisions.activeCommit(f.a)!.snapshot_id);
  const before = {
    author: await readFile(author),
    snapshotNames: (await readdir(join(snapshot, 'source'))).sort(),
    revision: f.host.revisions.activeCommit(f.a)!.revision,
    candidate: await readFile(join(f.sourceRoot, f.candidateA.path)),
    legacy: await readFile(join(f.sourceRoot, f.legacy.path)),
  };
  const listing = await listNames(f.a, 'owner');
  const issued = listing.items.find((item) => item.display_name === f.candidateA.path.slice(f.candidateA.path.lastIndexOf('/') + 1))!;
  const registered = await f.request(`/api/ui/v1/projects/${f.a}/local-assets`, declaration(f.a, issued.candidate_id, 'register-own'), { principal: 'owner', ui: true });
  expect(registered.status).toBe(200);
  const item = (await registered.json()) as { sha256: string; bytes: number; registration_digest: string; asset_id: string; media: { kind: string; extension: string }; recording_origin: string };
  expect(item.sha256).toBe(f.candidateA.sha256);
  expect(item.bytes).toBe(f.candidateA.bytes.length);
  expect(item.media).toMatchObject({ kind: 'audio', extension: 'wav' });
  expect(item.recording_origin).toBe('synthetic');
  // The same declaration replays to the same registration, with the same digest.
  const replayed = await f.request(`/api/ui/v1/projects/${f.a}/local-assets`, declaration(f.a, issued.candidate_id, 'register-own'), { principal: 'owner', ui: true });
  expect(replayed.status).toBe(200);
  expect(await replayed.json()).toEqual(item);
  // The registration is a fact of this project only.
  const inventory = await f.request(`/api/ui/v1/projects/${f.a}/asset-inventory?limit=64`, undefined, { principal: 'owner', ui: true });
  expect(inventory.status).toBe(200);
  expect(((await inventory.json()) as { items: { asset_id: string }[] }).items.map((row) => row.asset_id)).toEqual([item.asset_id]);
  expect(f.app.localAssets!.list(f.b, f.ui)).toEqual([]);
  // Nothing about the sources moved: not the author source, not the snapshot, not the
  // candidate bytes, and nothing was migrated out of the pre-partition layout.
  expect(await readFile(author)).toEqual(before.author);
  expect((await readdir(join(snapshot, 'source'))).sort()).toEqual(before.snapshotNames);
  expect(f.host.revisions.activeCommit(f.a)!.revision).toBe(before.revision);
  expect(await readFile(join(f.sourceRoot, f.candidateA.path))).toEqual(before.candidate);
  expect(await readFile(join(f.sourceRoot, f.legacy.path))).toEqual(before.legacy);
  expect(await readdir(join(f.sourceRoot, NARRATION_CANDIDATE_DIRECTORY))).toContain(f.legacy.path.slice(f.legacy.path.lastIndexOf('/') + 1));
  expect(await stat(join(f.sourceRoot, f.candidateA.path))).toMatchObject({ size: before.candidate.length });
}, 120000);
