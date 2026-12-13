import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { vendorRoot } from './helpers/created-project-fixture.js';
import { NarralensHost } from '../../../src/host/server.js';
import { ProjectCatalog } from '../../../src/host/projects/project-catalog.js';
import { CreationApplication } from '../../../src/host/agent-driven/creation-application.js';
import { CreativeProjectAuthority } from '../../../src/host/agent-driven/creative-project-authority.js';
import { ProductSqliteRepository } from '../../../src/host/agent-driven/product-sqlite-repository.js';
import { createTrustedCallerContext } from '../../../src/host/creative/trusted-context.js';
import { canonicalDigest, styleDigest } from '../../../src/host/creative/digest.js';
import { creativeInputClosure } from '../../../src/host/creative/creative-closure.js';
import {
  createCoverDecisionGuard,
  freezePersonalCoverBinding,
  readPersonalCoverContext,
  readPersonalCoverHistory,
  personalCoverPackagingKey,
  type CoverPackagingPorts,
} from '../../../src/host/agent-driven/cover-packaging-capability.js';
import { readCoverAdoptionBaseline } from '../../../src/host/media/project-cover-adoption-authority.js';
import type { LocalAsset } from '../../../src/host/agent-driven/local-asset-registry.js';
import type {
  ApplicationPorts, ExecutionBinding, IntakePut, JobReceipt, Ref, ResearchRunScope, ReviewPackage,
} from '../../../src/contracts/agent-driven-types.js';
import { validateAgentRouteInput, validateAgentRouteOutput } from '../../../src/contracts/agent-driven-validator.js';

/**
 * NL-010 封面 lane：**personal-short-film 的独立封面审核包（模块直测 + 真实 Host 纵链）**。
 *
 * 这一份用例打的是 `cover-packaging-capability` 这个**模块**，走的是**真的**东西：
 *
 * - **真 Host / 真 SQLite**（`NarralensHost` + `ProductSqliteRepository`）；
 * - **真 personal-short-film Run**：真的 `workflow.run.prepare` / `authorize` / `start`，
 *   真的 `task.prepare(assemble_draft)` 与真 worker，的样片评审包，真的
 *   `accept_and_adopt` 决定与真的 `change.apply`——**采用是真的那一笔**；
 * - **真封面候选**：真登记处（真 ffprobe、真重哈希）、真 ffmpeg 抽帧、真 PNG 字节；
 * - **真工作台会话**：`native-open` → 真 ticket exchange → 真 UI cookie + CSRF proof →
 *   真 `/narralens/api/ui/call`（`workbench.v1`）。
 *
 * 六个义务，六组证据：
 *
 * 1. **personal 正控**：请求真的发布一个**闸门中立**的封面包——不建闸门、不接受闸门、
 *    不动 Run 的状态、不动交付状态；候选真的能读回来。
 * 2. **精确重放**：同一个请求再来一次 → **原回执**、**零新增**（候选集、包、事件、
 *    幂等回执的计数都不动）。
 * 3. **`changes_requested` 打开下一代**：真的决定「要求修改」→ 再请求 → **第 1 代**，
 *    **位置不同、字节不同**；旧包原样留在那里。
 * 4. **负例矩阵**：研究档案 / 终态 Run / 非属主 → **零写入**地拒绝。
 * 5. **旧采用隔离**：旧采用下的封面历史**不**计入新采用的代次——新采用从第 0 代重新开始，
 *    旧历史原样保留。
 * 6. **legacy 守卫不变**：有 cover 闸门的旧 Run 仍然走 legacy 规则，personal 的规则没有
 *    渗进去。
 */

/** The principal of the fixture's project: the owner of every row. */
const OWNER = 'owner';
/** The other principal: the one that does not own the project. */
const OTHER = 'other';
/** The secret of the workbench operator. */
const OPERATOR_SECRET = 'personal-cover-operator-secret';
/** The moment the hand-written research Run of the negative case claims to be from. */
const NOW_ISO = '2026-12-11T00:00:00.000Z';
/** The rows a refusal must leave behind: nothing. */
const DURABLE_ROWS = [
  'cp_a0_artifact_version',
  'cp_a0_review_request',
  'cp_a0_content_decision',
  'operation_idempotency',
  'outbox',
] as const;

interface Session {
  readonly origin: string;
  readonly call: (operation: string, input: unknown) => Promise<Response>;
  readonly readMedia: (ref: string) => Promise<Response>;
  readonly close: () => void;
}

interface Fixture {
  readonly root: string;
  readonly host: NarralensHost;
  readonly app: CreationApplication;
  readonly restartHost: () => Promise<void>;
  readonly projectId: string;
  readonly runId: string;
  readonly deliveryExecution: ExecutionBinding;
  readonly resumeForDelivery: () => Promise<unknown>;
  readonly waitForJob: (jobId: string) => Promise<JobReceipt>;
  readonly writeRoot: string;
  readonly readRoot: string;
  readonly repository: ProductSqliteRepository;
  readonly ports: CoverPackagingPorts;
  /** The version of the research template this database really carries. */
  readonly researchTemplateVersion: 1;
  /**
   * THE SCOPE OF A REAL RESEARCH RUN OF THIS PROJECT. It is the personal scope of the
   * fixture with the research identity on it, so it is a scope the installed v1
   * research schema really accepts — not a loose object.
   */
  readonly researchScope: (runId: string) => ResearchRunScope;
  readonly call: <K extends keyof ApplicationPorts>(
    id: K, input: Parameters<ApplicationPorts[K]>[0], ui?: boolean,
  ) => Promise<Awaited<ReturnType<ApplicationPorts[K]>>>;
  readonly session: () => Promise<Session>;
  readonly counts: () => Record<string, number>;
  /**
   * THE SURFACES A COVER PACKAGE MUST NOT MOVE: the run's own state, its gates, its
   * step attempts and its delivery rows. A cover review is a review and nothing else.
   */
  readonly surfaces: () => {
    readonly state: string;
    readonly gates: readonly unknown[];
    readonly attempts: readonly unknown[];
    readonly deliveries: readonly unknown[];
  };
}

describe('the personal cover packaging: the gate-neutral cover package of a personal run', () => {
  let fixture: Fixture;

  beforeAll(async () => {
    fixture = await makeFixture();
  }, 900000);

  afterAll(async () => {
    await fixture?.host.close();
    if (fixture) await rm(fixture.root, { recursive: true, force: true });
  });

  it('publishes a GATE-NEUTRAL cover package, with the candidates really on disk', async () => {
    const session = await fixture.session();
    const before = fixture.counts();
    // THE SURFACES BEFORE THE REQUEST: the run's own state, its gates, its step
    // attempts and its delivery rows. A cover review moves none of them.
    const beforeSurfaces = fixture.surfaces();
    const beforeEntries = (await fixture.repository.transaction((tx) => tx.get('run', {
      project_id: fixture.projectId, run_id: fixture.runId,
    })))!.checkpoint_json.review_packages.length;
    const requested = await session.call('cover.packaging.request', { run_id: fixture.runId });
    expect(requested.status).toBe(200);
    const result = await requested.json() as {
      format: string; project_id: string; run_id: string; package_id: string;
      package_version: number; package_digest: string; candidate_set_id: string;
      candidate_set_digest: string; candidate_set_version: number;
      generation: number; candidate_generation: number; previous_package_id: string | null;
    };
    expect(result.format).toBe('narralens.personal-cover-package@1');
    expect(result.project_id).toBe(fixture.projectId);
    expect(result.run_id).toBe(fixture.runId);
    expect(result.generation).toBe(0);
    expect(result.candidate_generation).toBe(0);
    expect(result.previous_package_id).toBeNull();
    expect(result.package_version).toBe(1);
    expect(result.candidate_set_version).toBe(1);

    // THE RUN DID NOT MOVE. The cover package creates no gate, accepts no gate and
    // leaves the run's state, its gates and its attempts exactly as they were.
    const run = await fixture.repository.transaction((tx) => tx.get('run', {
      project_id: fixture.projectId, run_id: fixture.runId,
    }));
    expect(run).not.toBeNull();
    expect(run!.checkpoint_json.gates.some((gate) => gate.kind === 'cover')).toBe(false);
    expect(run!.state).not.toBe('completed');
    const coverEntries = run!.checkpoint_json.review_packages.filter((entry) => entry.kind === 'cover');
    expect(coverEntries).toHaveLength(1);
    expect(coverEntries[0]!.package_id).toBe(result.package_id);

    // AND THE FOUR SURFACES ARE EXACTLY EQUAL, ROW FOR ROW: the state, the gates, the
    // step attempts and the delivery rows. Not "still not completed" — the same.
    const afterSurfaces = fixture.surfaces();
    expect(afterSurfaces.state).toBe(beforeSurfaces.state);
    expect(afterSurfaces.gates).toEqual(beforeSurfaces.gates);
    expect(afterSurfaces.attempts).toEqual(beforeSurfaces.attempts);
    expect(afterSurfaces.deliveries).toEqual(beforeSurfaces.deliveries);
    // AND THE ONLY CHECKPOINT ENTRY THAT APPEARED IS THE COVER PACKAGE ITSELF.
    expect(run!.checkpoint_json.review_packages.length).toBe(beforeEntries + 1);

    // THE CANDIDATES ARE REALLY THERE: the listing reads them back off the disk and
    // re-hashes their bytes.
    const listed = await session.call('cover.candidate.read', {
      run_id: fixture.runId, package_id: result.package_id, package_version: 1,
    });
    expect(listed.status).toBe(200);
    const descriptor = await listed.json() as {
      project_id: string; run_id: string; package_id: string;
      candidate_set_id: string; covers: { cover_id: string; sha256: string; frame_index: number }[];
    };
    expect(descriptor.project_id).toBe(fixture.projectId);
    expect(descriptor.candidate_set_id).toBe(result.candidate_set_id);
    expect(descriptor.covers).toHaveLength(2);
    // And the counts really moved: a package, a candidate set and an event.
    const after = fixture.counts();
    expect(after['cp_a0_artifact_version']).toBe(before['cp_a0_artifact_version']! + 2);
    expect(after['cp_a0_review_request']).toBe(before['cp_a0_review_request']! + 1);
    expect(after['outbox']).toBe(before['outbox']! + 1);
  }, 300000);

  it('replays the EXACT request without writing anything new', async () => {
    const session = await fixture.session();
    const before = fixture.counts();
    const first = await session.call('cover.packaging.request', { run_id: fixture.runId });
    expect(first.status).toBe(200);
    const original = await first.json() as { package_id: string; package_digest: string };
    const beforeReplay = fixture.counts();
    const second = await session.call('cover.packaging.request', { run_id: fixture.runId });
    expect(second.status).toBe(200);
    const replayed = await second.json() as { package_id: string; package_digest: string };
    // The same receipt, field for field.
    expect(replayed.package_id).toBe(original.package_id);
    expect(replayed.package_digest).toBe(original.package_digest);
    // And NOT ONE row more: no second candidate set, no second package, no second
    // event and no second idempotency receipt.
    expect(fixture.counts()).toEqual(beforeReplay);
    expect(beforeReplay).toEqual(before);
  }, 300000);

  it('opens the NEXT generation when the cover was asked to change, with different frames', async () => {
    const session = await fixture.session();
    const first = await session.call('cover.packaging.request', { run_id: fixture.runId });
    expect(first.status).toBe(200);
    const original = await first.json() as {
      package_id: string; candidate_set_id: string; candidate_set_digest: string; generation: number;
    };
    const listed = await session.call('cover.candidate.read', {
      run_id: fixture.runId, package_id: original.package_id, package_version: 1,
    });
    const descriptor = await listed.json() as {
      covers: { cover_id: string; sha256: string; frame_index: number }[];
    };
    const firstFrames = descriptor.covers.map((cover) => cover.frame_index).sort((a, b) => a - b);
    const firstDigests = descriptor.covers.map((cover) => cover.sha256).sort();

    // THE HUMAN ASKED FOR CHANGES. The decision is a real trusted-UI decision on the
    // real package.
    const decision = await fixture.call('review.decide', {
      meta: { idempotency_key: 'personal-cover-changes', correlation_id: 'personal-cover-changes' },
      project_id: fixture.projectId,
      run_id: fixture.runId,
      package_id: original.package_id,
      package_version: 1,
      plan_version: 1,
      input_digest: (await readPackageInputDigest(fixture, original.package_id)),
      output_digest: (await readPackageOutputDigest(fixture, original.package_id)),
      quality_digest: (await readPackageQualityDigest(fixture, original.package_id)),
      choice: 'changes_requested',
      impact_id: null,
      plan_sha256: null,
    }, true);
    expect(decision.choice).toBe('changes_requested');

    // THE NEXT REQUEST IS A NEW GENERATION. The key is derived by the Host, and the
    // pictures really are different ones.
    const second = await session.call('cover.packaging.request', { run_id: fixture.runId });
    expect(second.status).toBe(200);
    const next = await second.json() as {
      package_id: string; candidate_set_id: string; candidate_set_digest: string;
      generation: number; candidate_generation: number; previous_package_id: string | null;
    };
    expect(next.generation).toBe(1);
    expect(next.candidate_generation).toBe(1);
    expect(next.previous_package_id).toBe(original.package_id);
    expect(next.package_id).not.toBe(original.package_id);
    expect(next.candidate_set_id).not.toBe(original.candidate_set_id);
    expect(next.candidate_set_digest).not.toBe(original.candidate_set_digest);

    const listedNext = await session.call('cover.candidate.read', {
      run_id: fixture.runId, package_id: next.package_id, package_version: 1,
    });
    expect(listedNext.status).toBe(200);
    const descriptorNext = await listedNext.json() as {
      covers: { cover_id: string; sha256: string; frame_index: number }[];
    };
    const nextFrames = descriptorNext.covers.map((cover) => cover.frame_index).sort((a, b) => a - b);
    const nextDigests = descriptorNext.covers.map((cover) => cover.sha256).sort();
    expect(nextFrames).not.toEqual(firstFrames);
    expect(nextDigests).not.toEqual(firstDigests);
    for (const digest of nextDigests) expect(firstDigests).not.toContain(digest);

    // THE OLD PACKAGE STAYS EXACTLY AS IT WAS: it is still there, still pending its
    // own state, and the run's own history carries BOTH packages.
    const run = await fixture.repository.transaction((tx) => tx.get('run', {
      project_id: fixture.projectId, run_id: fixture.runId,
    }));
    const entries = run!.checkpoint_json.review_packages.filter((entry) => entry.kind === 'cover');
    expect(entries).toHaveLength(2);
    const old = entries.find((entry) => entry.package_id === original.package_id);
    expect(old).toBeDefined();
    expect(old!.state).toBe('changes_requested');
    expect(entries.find((entry) => entry.package_id === next.package_id)!.state).toBe('pending');
  }, 300000);

  it('freezes an accepted gate-neutral cover into a Host-derived binding without moving workflow or delivery state', async () => {
    const session = await fixture.session();
    const published = await session.call('cover.packaging.request', { run_id: fixture.runId });
    expect(published.status).toBe(200);
    const coverPackage = await published.json() as { package_id: string; package_version: number };
    const listed = await session.call('cover.candidate.read', {
      run_id: fixture.runId,
      package_id: coverPackage.package_id,
      package_version: coverPackage.package_version,
    });
    expect(listed.status).toBe(200);
    const candidates = await listed.json() as { covers: { cover_id: string; sha256: string }[] };
    const selected = candidates.covers[0]!;
    const before = fixture.surfaces();
    const beforeCommit = fixture.host.revisions.activeCommit(fixture.projectId);

    const decision = await fixture.call('review.decide', {
      meta: { idempotency_key: 'personal-cover-accept-binding', correlation_id: 'personal-cover-accept-binding' },
      project_id: fixture.projectId,
      run_id: fixture.runId,
      package_id: coverPackage.package_id,
      package_version: coverPackage.package_version,
      plan_version: 1,
      input_digest: await readPackageInputDigest(fixture, coverPackage.package_id),
      output_digest: await readPackageOutputDigest(fixture, coverPackage.package_id),
      quality_digest: await readPackageQualityDigest(fixture, coverPackage.package_id),
      choice: 'accept',
      impact_id: null,
      // The frozen public review contract uses plan_sha256 as the accepted candidate
      // byte digest for cover packages; no parallel candidate-id request field exists.
      plan_sha256: selected.sha256,
    }, true);
    expect(decision).toMatchObject({ choice: 'accept' });

    const binding = await freezePersonalCoverBinding({
      ports: fixture.ports,
      project_id: fixture.projectId,
      run_id: fixture.runId,
      principal_id: OWNER,
    });
    expect(binding?.format).toBe('narralens.project-cover-binding@1');
    expect(binding?.digest).toMatch(/^[a-f0-9]{64}$/);
    const frozen = JSON.parse(binding!.document) as {
      project_id: string; run_id: string; principal_id: string;
      review_package_id: string; selection: { cover_id: string; sha256: string };
      cover: { relative_path: string };
      confirmation_id: string; decision_id: string;
    };
    expect(frozen).toMatchObject({
      project_id: fixture.projectId,
      run_id: fixture.runId,
      principal_id: OWNER,
      review_package_id: coverPackage.package_id,
      selection: { cover_id: selected.cover_id, sha256: selected.sha256 },
    });
    expect(frozen.decision_id).toBeTruthy();
    expect(frozen.confirmation_id).toBeTruthy();
    // The binding is not just a cached review receipt: the exact selected bytes are
    // re-read from the Host's private candidate roots each time it is derived.
    const candidatePath = join(fixture.writeRoot, frozen.cover.relative_path);
    const originalBytes = await readFile(candidatePath);
    try {
      const changedBytes = Buffer.from(originalBytes);
      changedBytes[changedBytes.length - 1] = changedBytes[changedBytes.length - 1]! ^ 0x01;
      await writeFile(candidatePath, changedBytes);
      expect(await freezePersonalCoverBinding({
        ports: fixture.ports,
        project_id: fixture.projectId,
        run_id: fixture.runId,
        principal_id: OWNER,
      })).toBeNull();
    } finally {
      await writeFile(candidatePath, originalBytes);
    }
    expect(await freezePersonalCoverBinding({
      ports: fixture.ports,
      project_id: fixture.projectId,
      run_id: fixture.runId,
      principal_id: OWNER,
    })).toEqual(binding);
    // Personal cover acceptance and binding derivation are project packaging facts.
    // They do not synthesize a gate or advance any run, chapter, step, or delivery row.
    expect(fixture.surfaces()).toEqual(before);
    expect(fixture.host.revisions.activeCommit(fixture.projectId)).toEqual(beforeCommit);
  }, 300000);

  it('refuses a terminal run, a research run and a foreign owner with ZERO writes', async () => {
    const session = await fixture.session();
    // THE TERMINAL RUN. The run's own record is really terminal now.
    await fixture.repository.transaction((tx) => {
      const run = tx.get('run', { project_id: fixture.projectId, run_id: fixture.runId })!;
      tx.put('run', { project_id: fixture.projectId, run_id: fixture.runId }, { ...run, state: 'completed' });
    });
    const beforeTerminal = fixture.counts();
    const beforeTerminalSurfaces = fixture.surfaces();
    const terminal = await session.call('cover.packaging.request', { run_id: fixture.runId });
    expect(terminal.status).not.toBe(200);
    expect(fixture.counts()).toEqual(beforeTerminal);
    expect(fixture.surfaces()).toEqual(beforeTerminalSurfaces);
    // The run is executable again.
    await fixture.repository.transaction((tx) => {
      const run = tx.get('run', { project_id: fixture.projectId, run_id: fixture.runId })!;
      tx.put('run', { project_id: fixture.projectId, run_id: fixture.runId }, { ...run, state: 'running' });
    });

    // THE FOREIGN OWNER. The module's own owner check refuses it, before any write.
    const beforeOwner = fixture.counts();
    const beforeOwnerSurfaces = fixture.surfaces();
    const foreign = await fixture.repository.transaction((tx) => {
      try {
        readPersonalCoverContext({
          ports: fixture.ports, tx, project_id: fixture.projectId,
          run_id: fixture.runId, principal_id: OTHER,
        });
        return null;
      } catch (error) {
        return error as { code?: string };
      }
    });
    expect(foreign).not.toBeNull();
    expect(foreign!.code).toBe('NOT_FOUND');
    expect(fixture.counts()).toEqual(beforeOwner);
    expect(fixture.surfaces()).toEqual(beforeOwnerSurfaces);

    // THE RESEARCH PROFILE. The refusal is decided from the run's OWN record: a real
    // research Run of this project, with the research template of this database and a
    // scope the installed research schema really accepts.
    const beforeResearch = fixture.counts();
    const beforeResearchSurfaces = fixture.surfaces();
    const researchRunId = 'run-research-cover';
    await fixture.repository.transaction((tx) => {
      tx.put('run', { project_id: fixture.projectId, run_id: researchRunId }, {
        project_id: fixture.projectId,
        run_id: researchRunId,
        run_scope_digest: 'a'.repeat(64),
        template_id: 'personal-research-film',
        template_version: fixture.researchTemplateVersion,
        current_plan_version: 1,
        state: 'ready',
        scope_json: fixture.researchScope(researchRunId),
        checkpoint_json: { workflow_revision: 1, observed_at: NOW_ISO, gates: [], attempts: [], review_packages: [] },
        created_at: NOW_ISO,
      });
    });
    // THE PUBLIC REQUEST PATH. The caller names the run and nothing else; the Host
    // itself reads the profile and refuses.
    const research = await session.call('cover.packaging.request', { run_id: researchRunId });
    expect(research.status).not.toBe(200);
    // THE WIRE CODE IS THE REFUSAL. The public message is the closed, local one and
    // says nothing about the profile, so the code is what is asserted here.
    const refused = await research.json() as { code?: string };
    expect(refused.code).toBe('CAPABILITY_UNAVAILABLE');
    // AND NOTHING WAS WRITTEN BY THE REFUSAL.
    expect(fixture.counts()).toEqual(beforeResearch);
    expect(fixture.surfaces()).toEqual(beforeResearchSurfaces);
  }, 300000);

  it('scopes the cover history to the CURRENT adoption, and derives the key from it', async () => {
    const baseline = readCoverAdoptionBaseline({
      revisions: fixture.host.revisions, project_id: fixture.projectId,
    });
    // THE HISTORY OF THE CURRENT ADOPTION: both packages belong to it, and the last
    // one was asked to change, so the next generation is the second one.
    const history = await fixture.repository.transaction((tx) => readPersonalCoverHistory({
      ports: fixture.ports, tx, project_id: fixture.projectId, run_id: fixture.runId,
      run: tx.get('run', { project_id: fixture.projectId, run_id: fixture.runId })!,
      baseline,
    }));
    expect(history.published).toBe(2);
    expect(history.generation).toBe(1);
    expect(history.previous_package_id).toBeTruthy();
    // The pictures of BOTH generations are on record: four positions and four digests.
    expect(new Set(history.used_frame_indices).size).toBe(4);
    expect(new Set(history.used_sha256s).size).toBe(4);

    // THE HISTORY OF ANOTHER ADOPTION IS EMPTY. A package that was promised over
    // another adoption does not open a generation and does not consume an alternative
    // position, so a new adoption starts again at the first generation and the old
    // history stays exactly as it was.
    const other = await fixture.repository.transaction((tx) => readPersonalCoverHistory({
      ports: fixture.ports, tx, project_id: fixture.projectId, run_id: fixture.runId,
      run: tx.get('run', { project_id: fixture.projectId, run_id: fixture.runId })!,
      baseline: { ...baseline, transaction_id: 'txn-another-adoption' },
    }));
    expect(other.published).toBe(0);
    expect(other.generation).toBe(0);
    expect(other.previous_package_id).toBeNull();
    expect(other.used_frame_indices).toEqual([]);
    expect(other.used_sha256s).toEqual([]);

    // THE KEY IS DERIVED, NEVER A CALLER'S WORD: the adoption and the generation are
    // part of it, and the same request always derives the same key.
    const first = personalCoverPackagingKey(fixture.projectId, fixture.runId, baseline.transaction_id, 0);
    const second = personalCoverPackagingKey(fixture.projectId, fixture.runId, baseline.transaction_id, 1);
    const otherAdoption = personalCoverPackagingKey(fixture.projectId, fixture.runId, 'txn-another-adoption', 0);
    expect(first).not.toBe(second);
    expect(first).not.toBe(otherAdoption);
    expect(personalCoverPackagingKey(fixture.projectId, fixture.runId, baseline.transaction_id, 0)).toBe(first);
  }, 300000);

  it('keeps the LEGACY cover chain on its own rules', async () => {
    // The guard dispatches on the run's OWN records: a run with a cover gate is the
    // legacy chain and is verified by the legacy rules, whatever the personal rules
    // say. The refusal below is the LEGACY one — the personal chain would have said
    // something else entirely.
    const guard = createCoverDecisionGuard(fixture.ports);
    const caller = createTrustedCallerContext({
      principal_id: OWNER, channel: 'trusted_ui', source: 'trusted_ui', session_ref: 'legacy-check',
    });
    const legacy = await fixture.repository.transaction((tx) => {
      const run = tx.get('run', { project_id: fixture.projectId, run_id: fixture.runId })!;
      // A LEGACY RUN: the old template, and a cover gate that was already decided.
      const legacyRun = {
        ...run,
        template_id: 'local-short-film' as const,
        checkpoint_json: {
          ...run.checkpoint_json,
          gates: [...run.checkpoint_json.gates, {
            gate_id: 'gate-cover', kind: 'cover' as const, state: 'accepted' as const,
            chapter_id: null, review_package_id: 'package-legacy-cover', decision_id: 'decision-legacy',
            input_digest: run.scope_json.input_digest, output_digest: '0'.repeat(64),
            reuse_of_gate_id: null, reason: 'legacy cover gate',
          }],
        },
      };
      try {
        guard.verify({
          tx,
          request: {
            meta: { idempotency_key: 'legacy-check', correlation_id: 'legacy-check' },
            project_id: fixture.projectId, run_id: fixture.runId,
            package_id: 'package-legacy-cover', package_version: 1, plan_version: 1,
            input_digest: run.scope_json.input_digest, output_digest: '0'.repeat(64),
            quality_digest: '0'.repeat(64), choice: 'accept',
            impact_id: null, plan_sha256: null,
          },
          caller,
          run: legacyRun,
          evidence: {
            project_id: fixture.projectId, run_id: fixture.runId,
            package_id: 'package-legacy-cover', package_version: 1,
            package_digest: '0'.repeat(64), candidate_set_id: null, candidate_set_digest: null,
            candidates: null, refusal: null, session_ref: caller.session_ref, principal_id: OWNER,
          },
        });
        return null;
      } catch (error) {
        return error as { code?: string; message?: string };
      }
    });
    expect(legacy).not.toBeNull();
    expect(legacy!.code).toBe('REVIEW_STALE');
    // THE LEGACY RULE, word for word: the personal chain has no such rule and would
    // have refused the profile instead.
    expect(legacy!.message).toBe('The cover gate was already decided.');
  }, 300000);

  it('publishes the accepted personal cover as a gate-neutral Coordinator snapshot', async () => {
    const session=await fixture.session();
    // The test is independently runnable: establish the trusted cover accept when the
    // fixture has not already reached it through an earlier integration case.
    const alreadyFrozen=await freezePersonalCoverBinding({ports:fixture.ports,project_id:fixture.projectId,
      run_id:fixture.runId,principal_id:OWNER});
    if(alreadyFrozen===null){
      const packageResponse=await session.call('cover.packaging.request',{run_id:fixture.runId});
      expect(packageResponse.status).toBe(200);
      const packageReceipt=await packageResponse.json() as {package_id:string;package_version:number};
      const listing=await session.call('cover.candidate.read',{run_id:fixture.runId,package_id:packageReceipt.package_id,
        package_version:packageReceipt.package_version});
      expect(listing.status).toBe(200);
      const candidates=await listing.json() as {covers:{sha256:string}[]};
      const selected=candidates.covers[0]!;
      const accepted=await fixture.call('review.decide',{meta:{idempotency_key:'cover-supplement-accept',correlation_id:'cover-supplement-accept'},
        project_id:fixture.projectId,run_id:fixture.runId,package_id:packageReceipt.package_id,package_version:packageReceipt.package_version,
        plan_version:1,input_digest:await readPackageInputDigest(fixture,packageReceipt.package_id),
        output_digest:await readPackageOutputDigest(fixture,packageReceipt.package_id),quality_digest:await readPackageQualityDigest(fixture,packageReceipt.package_id),
        choice:'accept',impact_id:null,plan_sha256:selected.sha256},true);
      expect(accepted).toMatchObject({choice:'accept'});
    }
    const beforeSurfaces=fixture.surfaces();
    const before=fixture.host.revisions.activeCommit(fixture.projectId)!;
    const result=await session.call('cover.supplement.publish',{run_id:fixture.runId});
    expect(result.status,await result.clone().text()).toBe(200);
    const receipt=await result.json() as {format:string;status:string;project_id:string;run_id:string;transaction_id:string;
      previous_revision:number;project_revision:number;snapshot_id:string;source_digest:string;outbox_event_id:number};
    expect(receipt).toMatchObject({format:'narralens.cover-supplement-receipt@1',status:'committed',project_id:fixture.projectId,
      run_id:fixture.runId,previous_revision:before.revision,project_revision:before.revision+1});
    const after=fixture.host.revisions.activeCommit(fixture.projectId)!;
    expect(after.snapshot_id).toBe(receipt.snapshot_id);
    expect(after.source_digest).toBe(receipt.source_digest);
    expect(after.transaction_id).toBe(receipt.transaction_id);
    expect(fixture.surfaces()).toEqual(beforeSurfaces);
    const transaction=fixture.host.revisions.projectTransaction(receipt.transaction_id)!;
    expect(transaction.kind).toBe('snapshot_publish');
    expect(transaction.state).toBe('committed');
    const request=JSON.parse(transaction.request_json) as Record<string,unknown>;
    expect(request.format).toBe('narralens.cover-supplement-request@1');
    expect(request.run_id).toBe(fixture.runId);
    expect(request.cover_binding).toMatchObject({format:'narralens.project-cover-binding@1'});
    expect(request.producer_lineage_digest).toMatch(/^[a-f0-9]{64}$/);
    const nextFact=fixture.app.creation.sourceFact(fixture.projectId,receipt.snapshot_id)!;
    const frozen=JSON.parse((request.cover_binding as {document:string}).document) as {selection:{sha256:string}};
    const addedCover=nextFact.assets.find(asset=>asset.sha256===frozen.selection.sha256);
    expect(addedCover).toBeDefined();
    expect(nextFact.roots).toContain(addedCover!.path);
    const previousFilm=await readFile(join(fixture.host.snapshots.snapshotRoot(fixture.projectId,before.snapshot_id),'source','film.html'));
    const nextFilm=await readFile(join(fixture.host.snapshots.snapshotRoot(fixture.projectId,receipt.snapshot_id),'source','film.html'));
    expect(createHash('sha256').update(nextFilm).digest('hex')).toBe(createHash('sha256').update(previousFilm).digest('hex'));
    await fixture.restartHost();
    const reopened=await fixture.app.committedSnapshots.acquireNativeFacts(fixture.projectId,receipt.transaction_id,OWNER);
    try{
      expect(reopened.facts.snapshot_id).toBe(receipt.snapshot_id);
      expect(reopened.facts.cover?.sha256).toBe(frozen.selection.sha256);
      expect(reopened.assertCurrent()).toBe(true);
    }finally{reopened.release();}
    await fixture.resumeForDelivery();
    const delivery=fixture.host.revisions.activeCommit(fixture.projectId)!;
    const prepared=await fixture.call('task.prepare',{meta:{idempotency_key:'cover-supplement-render',correlation_id:'cover-supplement-render'},
      project_id:fixture.projectId,kind:'render_snapshot',input_refs:[],snapshot_id:delivery.snapshot_id,base_revision:delivery.revision,
      source_digest:delivery.source_digest,execution:fixture.deliveryExecution,render_spec:null,use_host_render_defaults:true});
    const durable=fixture.host.revisions.compose(db=>db.prepare('SELECT request_json FROM created_task_input WHERE job_id=?').get(prepared.job_id)) as {request_json:string}|undefined;
    expect(durable).toBeDefined();
    expect(JSON.parse(durable!.request_json)).toMatchObject({cover_binding:request.cover_binding,execution:fixture.deliveryExecution});
    const terminal=await fixture.waitForJob(prepared.job_id);
    expect(terminal.state,JSON.stringify(terminal)).toBe('succeeded');
    const deliveryRead=await fixture.call('delivery.read',{project_id:fixture.projectId,job_id:prepared.job_id});
    expect(deliveryRead).toMatchObject({project_id:fixture.projectId,job_id:prepared.job_id,state:'ready',qc:'passed'});
    expect(deliveryRead.manifest).not.toBeNull();
    expect(deliveryRead.manifest!.qc.find(item=>item.id==='cover')).toMatchObject({status:'pass'});
    const attachmentSession=await fixture.session();
    try{
      const coverRef=deliveryRead.manifest!.supplement_refs.find(ref=>ref.sha256===frozen.selection.sha256);
      expect(coverRef).toBeDefined();
      const descriptorResponse=await attachmentSession.call('delivery.attachment.describe',{
        job_id:prepared.job_id,attachment_id:coverRef!.id,
      });
      expect(descriptorResponse.status,await descriptorResponse.clone().text()).toBe(200);
      const descriptor=await descriptorResponse.json() as {format:string;ref:string;sha256:string;bytes:number;name:string;delivery_id:string};
      expect(descriptor).toMatchObject({format:'narralens.delivery-attachment-descriptor@1',sha256:frozen.selection.sha256,delivery_id:deliveryRead.manifest!.delivery_id});
      const media=await attachmentSession.readMedia(descriptor.ref);
      expect(media.status,await media.clone().text()).toBe(200);
      const served=Buffer.from(await media.arrayBuffer());
      expect(served.byteLength).toBe(descriptor.bytes);
      expect(createHash('sha256').update(served).digest('hex')).toBe(frozen.selection.sha256);
    }finally{attachmentSession.close();}
  },300000);
});

/**
 * The digests the decision is bound to.
 *
 * They are the digests OF THE PACKAGE DOCUMENT ITSELF — the very fields the Host
 * compares the decision against — so they are read out of the published body and not
 * out of some other digest that happens to sit next to it.
 */
async function readPackageInputDigest(f: Fixture, packageId: string): Promise<string> {
  return f.repository.transaction((tx) => {
    const review = tx.get('review_request', {
      project_id: f.projectId, run_id: f.runId, review_id: packageId,
    })!;
    const row = tx.get('artifact_version', {
      project_id: f.projectId, artifact_id: review.artifact_id, version: review.artifact_version,
    })!;
    return (row.content_json as ReviewPackage).input_digest;
  });
}

/** The output digest of the published package. */
async function readPackageOutputDigest(f: Fixture, packageId: string): Promise<string> {
  return f.repository.transaction((tx) => {
    const review = tx.get('review_request', {
      project_id: f.projectId, run_id: f.runId, review_id: packageId,
    })!;
    const row = tx.get('artifact_version', {
      project_id: f.projectId, artifact_id: review.artifact_id, version: review.artifact_version,
    })!;
    return (row.content_json as ReviewPackage).output_digest;
  });
}

/** The quality digest of the published package. */
async function readPackageQualityDigest(f: Fixture, packageId: string): Promise<string> {
  return f.repository.transaction((tx) => {
    const review = tx.get('review_request', {
      project_id: f.projectId, run_id: f.runId, review_id: packageId,
    })!;
    const row = tx.get('artifact_version', {
      project_id: f.projectId, artifact_id: review.artifact_id, version: review.artifact_version,
    })!;
    return (row.content_json as ReviewPackage).quality_digest;
  });
}

/**
 * THE REAL PERSONAL FIXTURE.
 *
 * A real Host, a real project, a real personal-short-film Run, a real sample that was
 * really accepted and really adopted — and therefore a real adopted source to take a
 * cover from.
 */
async function makeFixture(): Promise<Fixture> {
  const root = await mkdtemp(join(tmpdir(), 'narralens-personal-cover-'));
  await mkdir(join(root, 'inputs'), { recursive: true });
  const writeRoot = join(root, 'cover-write');
  const readRoot = join(root, 'cover-read');
  await mkdir(writeRoot, { recursive: true });
  await mkdir(readRoot, { recursive: true });
  let app!: CreationApplication;
  let host!: NarralensHost;
  const makeHost=()=>new NarralensHost({
    catalog: new ProjectCatalog(new Map()),
    dbPath: join(root, 'host.sqlite'),
    snapshotsRoot: join(root, 'snapshots'),
    adoptionStagingRoot: join(root, 'stage'),
    migrationsRoot: join(root, 'migrations'),
    derivedRoot: join(root, 'derived'),
    openFilmVendorRoot: vendorRoot,
    isolatedStudioRuntimeRoot: join(root, 'studio-runtime'),
    agentApplication: (instance) => {
      app = new CreationApplication(instance, {
        createdRoot: join(root, 'projects'),
        vendorRoot,
        nativeStage: { width: 320, height: 180 },
        localAssets: { sourceRoot: join(root, 'inputs'), storageRoot: join(root, 'local-assets') },
        worker: { pollMs: 10 },
        // THE RESEARCH PROFILE IS ENABLED so that the research refusal can be proved
        // against a real research Run of this project. It is the **v1** research
        // profile: the refusal is about the research profile itself, and the v2
        // research schema belongs to another lane's frozen identity — enabling it here
        // would drag that identity into this lane's evidence for nothing.
        enableResearchProfile: true,
        // THE COVER ROOTS: the write root is the explicitly authorised one, the read
        // root is a stable, separate one.
        coverCandidateRoot: writeRoot,
        coverCandidateReadRoot: readRoot,
        coverCandidateProductionEnabled: true,
      });
      return app;
    },
  });
  host=makeHost();
  await host.listen(0);
  // THE RESEARCH TEMPLATE OF THIS DATABASE: the negative case names a real research
  // Run, so it needs the template the research migration really installed.
  //
  // The research **v1** row is installed by the research v2 migration — the row of the
  // shipped `contracts/agent-driven-a.v2.migration.sql` (its INSERT, verbatim) — while
  // the v1 research schema only widens the template table's own constraints. This
  // fixture therefore installs exactly that row, with the shipped values and nothing
  // else, so the research Run below is a Run of a real research template rather than a
  // Run of an invented one.
  host.revisions.compose((db: DatabaseSync) => {
    const present = db.prepare(
      "SELECT version FROM cp_a0_template_version WHERE template_id='personal-research-film' ORDER BY version LIMIT 1",
    ).get() as { version?: number } | undefined;
    if (present === undefined) {
      db.prepare(
        "INSERT INTO cp_a0_template_version(template_id,version,parent_version,execution_digest,capability_id,capability_version,definition_json,created_at) VALUES(?,?,?,?,?,?,?,?)",
      ).run(
        'personal-research-film',
        1,
        null,
        '1ea58843a3acd145b36adca1038fcece4c72e239ce5cd0a668da665a6464961c',
        'clip.prepare',
        '1',
        '{"capability_ids":["clip.prepare","snapshot.render","qc.inspect","delivery.package"],"composition":"fixed_research_v1","execution_digest":"1ea58843a3acd145b36adca1038fcece4c72e239ce5cd0a668da665a6464961c","stage_ids":["definition","sample","first_chapter","chapters","delivery"],"status":"published","template_id":"personal-research-film","template_version":1}',
        NOW_ISO,
      );
    }
  });
  const researchTemplateVersion = host.revisions.compose((db: DatabaseSync) => {
    const row = db.prepare(
      "SELECT version FROM cp_a0_template_version WHERE template_id='personal-research-film' ORDER BY version LIMIT 1",
    ).get() as { version?: number } | undefined;
    if (row?.version !== 1) throw new Error('The research template v1 of this database is missing');
    return 1 as const;
  });
  let driver = app.auth.issue({ principal_id: OWNER, channel: 'authenticated', expires_at: Date.now() + 900000 });
  let ui = app.auth.issue({ principal_id: OWNER, channel: 'trusted_ui', expires_at: Date.now() + 900000 });
  const restartHost=async()=>{await host.close();host=makeHost();await host.listen(0);
    driver=app.auth.issue({principal_id:OWNER,channel:'authenticated',expires_at:Date.now()+900000});
    ui=app.auth.issue({principal_id:OWNER,channel:'trusted_ui',expires_at:Date.now()+900000});};
  const request = (path: string, body?: unknown, human = false): Promise<Response> => fetch(host.origin + path, {
    method: body === undefined ? 'GET' : 'POST',
    headers: {
      Origin: host.origin,
      ...(human
        ? { Cookie: `${app.auth.cookieName}=${ui.token}`, 'X-Narralens-CSRF': ui.csrf! }
        : { Authorization: `Bearer ${driver.token}` }),
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const call = async <K extends keyof ApplicationPorts>(
    id: K, input: Parameters<ApplicationPorts[K]>[0], human = false,
  ): Promise<Awaited<ReturnType<ApplicationPorts[K]>>> => validateAgentRouteOutput(
    id,
    await app.dispatcher.invoke(id, validateAgentRouteInput(id, input), human ? ui.principal : driver.principal),
  );

  // THE BOOTSTRAP: the real intake, the real confirmation, the real project.
  const vectors = JSON.parse(readFileSync('docs/agent-driven-v1/cp-a0/contract-vectors.json', 'utf8')) as {
    vectors: { id: string; value: unknown }[];
  };
  const input = structuredClone(vectors.vectors.find((vector) => vector.id === 'definition:IntakePut:valid')!.value) as IntakePut;
  input.intake_id = null;
  input.base_version = 0;
  input.brief.local_asset_ids = [];
  input.brief.narration_asset_id = null;
  Object.assign(input.brief.content_brief.material_strategy, {
    asset_ids: [], narration_asset_id: null, rights_refs: [],
  });
  input.brief.content_brief.script_ref = null;
  input.brief.content_brief.style.style_digest = styleDigest(input.brief.content_brief.style);
  const saved = await request('/api/agent/v1/intakes', input);
  if (saved.status !== 200) throw new Error('The fixture intake was not accepted');
  const intake = await saved.json() as { intake_id: string; version: number; brief_sha256: string };
  const confirmed = await request(`/api/agent/v1/intakes/${intake.intake_id}/decision`, {
    meta: { idempotency_key: 'fixture-confirm', correlation_id: 'fixture-confirm' },
    intake_version: intake.version, brief_sha256: intake.brief_sha256, choice: 'confirm_brief',
  }, true);
  if (confirmed.status !== 200) throw new Error('The fixture confirmation was not accepted');
  const decision = await confirmed.json() as { decision_id: string };
  const created = await request('/api/agent/v1/projects', {
    meta: { idempotency_key: 'fixture-create', correlation_id: 'fixture-create' },
    intake_id: intake.intake_id, intake_version: intake.version, decision_id: decision.decision_id,
  });
  if (created.status !== 202) throw new Error('The fixture creation was not accepted');
  let job = await created.json() as JobReceipt;
  const until = Date.now() + 60000;
  while (Date.now() < until && job.state !== 'succeeded') {
    if (['failed', 'cancelled', 'attention'].includes(job.state)) throw new Error('The fixture creation failed');
    await new Promise((resolve) => setTimeout(resolve, 20));
    const response = await request(`/api/agent/v1/projects/${job.project_id}/jobs/${job.job_id}`);
    job = await response.json() as JobReceipt;
  }
  if (job.state !== 'succeeded' || !job.project_id) throw new Error('The fixture creation did not converge');
  const projectId = job.project_id;
  const commit = host.revisions.activeCommit(projectId)!;

  // THE MEDIA: a real video with really different frames, and a real voice track.
  const ffmpeg = (args: string[]): void => {
    execFileSync('ffmpeg', ['-nostdin', '-hide_banner', '-v', 'error', ...args], { timeout: 120000, windowsHide: true });
  };
  ffmpeg(['-f', 'lavfi', '-i', 'testsrc2=size=320x180:rate=30:duration=60', '-threads', '1',
    '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', join(root, 'inputs', 'video.mp4')]);
  ffmpeg(['-f', 'lavfi', '-i', 'sine=frequency=430:sample_rate=48000:duration=60', '-threads', '1',
    '-c:a', 'pcm_s16le', join(root, 'inputs', 'voice.wav')]);
  const trustedUi = createTrustedCallerContext({
    principal_id: OWNER, channel: 'trusted_ui', source: 'trusted_ui', session_ref: 'fixture-ui',
  });
  const assets: LocalAsset[] = [];
  for (const [file, kind] of [['video.mp4', 'video'], ['voice.wav', 'audio']] as const) {
    const bytes = await readFile(join(root, 'inputs', file));
    assets.push(await app.localAssets!.import({
      project_id: projectId, idempotency_key: `import-${kind}`, relative_path: file,
      expected_sha256: createHash('sha256').update(bytes).digest('hex'), kind,
      source: { kind: 'generated', label: 'Locally generated diagnostic signal, no creator claim' },
      license: { status: 'cleared', label: 'Self-generated local diagnostic signal only', commercial_use: false },
      recording_origin: kind === 'audio' ? 'synthetic' : null,
      attestation_ref: `diagnostic-${kind}`,
    }, trustedUi));
  }

  // THE BRIEF, THE SCRIPT AND THE STORYBOARD: the film really shows the picture
  // segment, so the cover really has a visible window to take its frames out of.
  const creation = app.creation.forProject(projectId)!;
  const brief = structuredClone(creation.brief);
  brief.duration_seconds = 60;
  brief.local_asset_ids = assets.map((asset) => asset.asset_id);
  brief.narration_asset_id = assets[1]!.asset_id;
  Object.assign(brief.content_brief.material_strategy, {
    asset_ids: brief.local_asset_ids,
    narration_asset_id: brief.narration_asset_id,
    rights_refs: assets.map((asset) => ({ id: asset.rights_ref, version: 1, sha256: asset.registration_digest })),
  });
  const updated = await call('intake.put', {
    meta: { idempotency_key: 'update', correlation_id: 'update' },
    intake_id: creation.request.intake_id, base_version: 1, brief,
  });
  const repository = new ProductSqliteRepository(host.revisions);
  const closure = await repository.transaction((tx) => canonicalDigest(
    creativeInputClosure(tx, intake.intake_id, updated.version),
  ));
  const script = await call('artifact.put', {
    meta: { idempotency_key: 'script', correlation_id: 'script' },
    project_id: projectId, artifact_id: null, base_version: 0, input_digest: closure,
    content: {
      kind: 'script',
      paragraphs: [
        { paragraph_id: 'p1', text: '本地诊断第一段。' },
        { paragraph_id: 'p2', text: '本地诊断第二段。' },
        { paragraph_id: 'p3', text: '可编辑概念说明。' },
      ],
    },
    input_refs: [],
  });
  const board = await call('artifact.put', {
    meta: { idempotency_key: 'board', correlation_id: 'board' },
    project_id: projectId, artifact_id: null, base_version: 0, input_digest: closure,
    content: {
      kind: 'storyboard', fps: 30,
      shots: [
        { shot_id: 's1', paragraph_id: 'p1', asset_id: assets[0]!.asset_id, duration_frames: 600, caption: '第一段诊断字幕', concept_text: '' },
        { shot_id: 's2', paragraph_id: 'p2', asset_id: assets[0]!.asset_id, duration_frames: 600, caption: '第二段诊断字幕', concept_text: '' },
        { shot_id: 's3', paragraph_id: 'p3', asset_id: null, duration_frames: 600, caption: '概念说明', concept_text: '原生可编辑概念' },
      ],
    },
    input_refs: [script.ref],
  });
  const style = await repository.transaction((tx) => {
    const row = tx.list('artifact_version', { project_id: projectId }).find((artifact) => artifact.kind === 'brief')!;
    return { id: row.artifact_id, version: row.version, sha256: row.content_digest };
  });
  const content = await call('content.relay', {
    meta: { idempotency_key: 'content', correlation_id: 'content' },
    project_id: projectId, intake_id: intake.intake_id, intake_version: updated.version, input_digest: closure,
    request_id: 'diagnostic-content', choice: 'accept_content', source: 'driver_relay',
    source_message_ref: 'automated_diagnostic_not_human_approval',
  });

  // THE PERSONAL RUN: really prepared, really authorized, really started.
  const run = await call('workflow.run.prepare', {
    meta: { idempotency_key: 'run', correlation_id: 'run' },
    project_id: projectId, intake_decision_id: content.decision_id,
    template_id: 'personal-short-film', template_version: 1,
    input_refs: [script.ref, board.ref], input_digest: closure, style_ref: style, content_type: 'short_film',
  });
  const grant = await call('workflow.run.authorize', {
    meta: { idempotency_key: 'authorize', correlation_id: 'authorize' },
    project_id: projectId, run_id: run.run_id, scope_digest: run.scope_digest, choice: 'authorize',
  }, true);
  const command = {
    project_id: projectId, run_id: run.run_id, expected_plan_version: 1 as const,
    run_scope_digest: run.scope_digest, authorization_id: grant.authorization_id,
  };
  await call('workflow.run.start', { ...command, meta: { idempotency_key: 'start', correlation_id: 'start' } });

  // THE SAMPLE: really assembled, really reviewed, really accepted AND really adopted.
  const execution = {
    run_id: run.run_id, plan_version: 1 as const, step_id: 'sample', attempt: 1,
    input_digest: closure, run_scope_digest: run.scope_digest, authorization_id: grant.authorization_id,
  };
  const resumeForDelivery=()=>call('workflow.run.resume',{...command,meta:{idempotency_key:'cover-supplement-resume-delivery',correlation_id:'cover-supplement-resume-delivery'}});
  const waitForJob=(jobId:string)=>terminalJob(request,projectId,jobId);
  const prepared = await call('task.prepare', {
    meta: { idempotency_key: 'assemble', correlation_id: 'assemble' },
    project_id: projectId, kind: 'assemble_draft', input_refs: [script.ref, board.ref],
    snapshot_id: commit.snapshot_id, base_revision: 1, source_digest: commit.source_digest,
    execution, render_spec: null,
  });
  const terminal = await terminalJob(request, job.project_id, prepared.job_id);
  expect(terminal.state).toBe('succeeded');
  let sample: ReviewPackage | undefined;
  const previewEnd = Date.now() + 240000;
  while (Date.now() < previewEnd) {
    const current = await call('workflow.run.read', { project_id: projectId, run_id: run.run_id });
    const id = current.gates.find((gate) => gate.kind === 'sample')?.review_package_id;
    if (id) {
      sample = await call('review.read', { project_id: projectId, run_id: run.run_id, package_id: id });
      break;
    }
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  expect(sample).toBeDefined();
  const sampleDecision = await call('review.decide', {
    meta: { idempotency_key: 'review', correlation_id: 'review' },
    project_id: projectId, run_id: run.run_id, package_id: sample!.package_id, package_version: sample!.version,
    plan_version: 1, input_digest: sample!.input_digest, output_digest: sample!.output_digest,
    quality_digest: sample!.quality_digest, choice: 'accept_and_adopt',
    impact_id: sample!.impact!.impact_id, plan_sha256: sample!.impact!.plan_sha256,
  }, true);
  await call('change.apply', {
    meta: { idempotency_key: 'adopt', correlation_id: 'adopt' },
    project_id: projectId, base_revision: 1, source_digest: commit.source_digest,
    impact_id: sample!.impact!.impact_id, approval_id: sampleDecision.approval!.approval_id, execution,
  });

  const ports: CoverPackagingPorts = {
    repository,
    authority: new CreativeProjectAuthority(app.creation),
    revisions: host.revisions,
    creation: app.creation,
    native: app.committedSnapshots,
    resolver: app.localAssets!,
    private_candidate_root: writeRoot,
    private_candidate_roots: [readRoot, writeRoot],
    may_produce: true,
    may_issue: true,
  };
  const counts = (): Record<string, number> => host.revisions.compose((db: DatabaseSync) => {
    const rows: Record<string, number> = {};
    for (const table of DURABLE_ROWS) {
      rows[table] = Number((db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number }).n);
    }
    return rows;
  });
  // THE SURFACES A COVER PACKAGE MUST NOT MOVE. They are read from the durable rows
  // themselves, not from the checkpoint's own summary.
  const surfaces = (): {
    readonly state: string;
    readonly gates: readonly unknown[];
    readonly attempts: readonly unknown[];
    readonly deliveries: readonly unknown[];
  } => host.revisions.compose((db: DatabaseSync) => {
    const row = db.prepare('SELECT state,checkpoint_json FROM cp_a0_run WHERE project_id=? AND run_id=?')
      .get(projectId, run.run_id) as { state?: string; checkpoint_json?: string } | undefined;
    if (row?.state === undefined || row.checkpoint_json === undefined) {
      throw new Error('The fixture run of this database is missing');
    }
    const checkpoint = JSON.parse(row.checkpoint_json) as { gates?: unknown[] };
    return {
      state: row.state,
      gates: checkpoint.gates ?? [],
      attempts: db.prepare(
        'SELECT step_id,attempt,state,job_id,output_artifact_id,output_version FROM cp_a0_step_attempt WHERE project_id=? AND run_id=? ORDER BY step_id,attempt',
      ).all(projectId, run.run_id),
      deliveries: db.prepare(
        'SELECT delivery_id,render_id,attempt,snapshot_id,manifest_digest,published_ref FROM cp_a0_delivery WHERE project_id=? AND run_id=? ORDER BY delivery_id',
      ).all(projectId, run.run_id),
    };
  });
  // THE SCOPE OF A REAL RESEARCH RUN OF THIS PROJECT: the personal scope of the
  // fixture with the research identity on it, and the real research inputs of the
  // fixture's own script, storyboard and narration.
  const researchScope = (researchRunId: string): ResearchRunScope => ({
    project_id: projectId,
    run_id: researchRunId,
    plan_version: 1,
    template_id: 'personal-research-film',
    template_version: 1,
    execution_digest: '1ea58843a3acd145b36adca1038fcece4c72e239ce5cd0a668da665a6464961c',
    input_digest: closure,
    content_type: 'chaptered_research',
    style_ref: style,
    capability_fingerprint: 'a'.repeat(64),
    allowed_actions: [
      'clip.prepare',
      'snapshot.render',
      'qc.inspect',
      'delivery.package',
      'change.prepare',
      'change.apply',
    ],
    allow_paid: false,
    allow_external_write: false,
    allow_runtime_mutation: false,
    research_inputs: {
      sample: { script_ref: script.ref, storyboard_ref: board.ref, narration_asset_id: assets[1]!.asset_id },
      first_chapter: { script_ref: script.ref, storyboard_ref: board.ref, narration_asset_id: assets[1]!.asset_id },
      chapters: { script_ref: script.ref, storyboard_ref: board.ref, narration_asset_id: assets[1]!.asset_id },
      first_chapter_paragraph_ids: ['p1'],
    },
  });
  const session = async (): Promise<Session> => {
    const opened = await request(`/api/ui/v1/projects/${projectId}/native-open`, {}, true);
    expect(opened.status).toBe(200);
    const entry = new URL((await opened.json() as { url: string }).url);
    const exchanged = await fetch(`${entry.origin}/narralens/session/exchange`, {
      method: 'POST',
      headers: { Origin: entry.origin, 'Content-Type': 'application/json' },
      body: JSON.stringify({ ticket: entry.hash.slice('#native_ticket='.length) }),
    });
    expect(exchanged.status).toBe(200);
    const grantBody = await exchanged.json() as { ui?: { csrf: string } };
    const cookies = exchanged.headers.getSetCookie();
    const uiCookie = cookies.find((value) => /^narralens_ui_[0-9a-f]+=/.test(value))!.split(';')[0]!;
    return {
      origin: entry.origin,
      call: (operation: string, body: unknown): Promise<Response> => fetch(`${entry.origin}/narralens/api/ui/call`, {
        method: 'POST',
        headers: {
          Origin: entry.origin,
          Cookie: uiCookie,
          'X-Narralens-Workbench-CSRF': grantBody.ui!.csrf,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ surface: 'workbench.v1', operation, input: body }),
      }),
      readMedia: (ref: string): Promise<Response> => fetch(`${entry.origin}/narralens/api/ui/review-media/${encodeURIComponent(ref)}`, {
        headers:{Origin:entry.origin,Cookie:uiCookie,'X-Narralens-Workbench-CSRF':grantBody.ui!.csrf},
      }),
      close: () => { /* the session lives as long as the Host does */ },
    };
  };
  return {
    root, get host(){return host;},get app(){return app;}, restartHost,projectId, runId: run.run_id,deliveryExecution:{...execution,step_id:'delivery'},resumeForDelivery,waitForJob,writeRoot, readRoot, repository, ports,
    researchTemplateVersion, researchScope, call, session, counts, surfaces,
  };
}

/** Wait until the real Job is terminal. */
async function terminalJob(
  request: (path: string, body?: unknown, human?: boolean) => Promise<Response>,
  projectId: string,
  jobId: string,
  timeout = 300000,
): Promise<JobReceipt> {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    const response = await request(`/api/agent/v1/projects/${projectId}/jobs/${jobId}`);
    expect(response.status).toBe(200);
    const receipt = await response.json() as JobReceipt;
    if (['succeeded', 'failed', 'cancelled', 'attention'].includes(receipt.state)) return receipt;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error('The real production Job did not converge');
}
