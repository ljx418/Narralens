/**
 * NL-008 · a reused route, one adjusted chart accent, and a re-export after a cold rebuild.
 *
 * The scenario is the one the NL-008 acceptance design asks for, in one isolated trial
 * project and inside the product's own boundaries:
 *
 *   1. a published route version is REUSED by a run of the trial project;
 *   2. ONE controlled parameter — the chart accent — is adjusted, published as the next
 *      route version, and the produced storyboard differs from the previous one in that
 *      parameter and in nothing else;
 *   3. the Host is REBUILT on the same root, and the SAVED BINDING exports a NEW artifact;
 *   4. the OLD artifact is read back from the rebuilt Host, byte for byte;
 *   5. the formal RE-EXPORT from the SAME adopted snapshot (NL-008 ACCEPTANCE_DESIGN §4.4,
 *      never executed in the first round — INDEPENDENT_REVIEW.md §7) is attempted with a
 *      new deliberate user operation, and whatever the product actually does with it is
 *      recorded: a NEW Job and a second publication, or a refusal with its own code.
 *      It is never a retry of a failed Job and never another project.
 *
 * Everything here is the real product: the real Host, the real route store, the real
 * workflow service, the real native assembler, the real pinned renderer and the real
 * delivery. The only synthetic material is one locally generated 60-second sine tone
 * (no creator narration, no external network, no old project, no new renderer). The
 * chart scene is the real NL-007 PMI comparison scene, read from the checked-in
 * fixture, so the accent target is the documented one: `scene-nl007-pmi / production /
 * [1, 2]` — the bar and the number that reads it.
 *
 * The test is HEAVY (two full productions plus a re-export), so it is opt-in:
 *
 *   NARRALENS_ISOLATED_ROUTE_REEXPORT=1 npx vitest run --config vitest.config.ts \
 *     tests/agent-driven/integration/v2-route-reexport.test.ts
 *
 * Without that variable the file contributes no run at all.
 */

import { expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { createdProjectFixture, vendorRoot } from './helpers/created-project-fixture.js';
import { NarralensHost } from '../../../src/host/server.js';
import { ProjectCatalog } from '../../../src/host/projects/project-catalog.js';
import { CreationApplication } from '../../../src/host/agent-driven/creation-application.js';
import { ProductSqliteRepository } from '../../../src/host/agent-driven/product-sqlite-repository.js';
import { creativeInputClosure } from '../../../src/host/creative/creative-closure.js';
import { canonicalDigest } from '../../../src/host/creative/digest.js';
import { applyWorkflowChartAccent, WORKFLOW_CHART_ACCENT_FILLS } from '../../../src/host/creative/workflow-route-storyboard.js';
import { createTrustedCallerContext } from '../../../src/host/creative/trusted-context.js';
import { validateAgentRouteInput, validateAgentRouteOutput } from '../../../src/contracts/agent-driven-validator.js';
import { titleCandidateChoices, titleCandidatePrompt, TITLE_CANDIDATE_QUESTION_ID } from '../../../src/contracts/title-candidate-contract.js';
import type { AgentPrincipal } from '../../../src/host/agent-driven/scoped-auth.js';
import type {
  ApplicationPorts,
  Delivery,
  ExplainerScene,
  JobReceipt,
  Ref,
  RunPrepare,
  Storyboard,
  WorkflowRun,
} from '../../../src/contracts/agent-driven-types.js';
import type {
  WorkflowChartAccentTarget,
  WorkflowRouteBindingInput,
  WorkflowRouteDefinition,
  WorkflowRouteVersion,
} from '../../../src/contracts/workflow-route-contract.js';
import { NL007_CONTROL_SCENE, NL007_PMI_SCENE } from '../fixtures/nl007-pmi-storyboard-fragment.js';

/** The route family lives under its own path; publish is the only trusted-UI operation. */
const ROUTE_PATH = '/api/agent/v1/workflow-routes/';
/** The three registered stages of the fixed personal short-film executor. */
const ROUTE_NODES = [
  { id: 'definition', after: [], capabilities: [] },
  { id: 'sample', after: ['definition'], capabilities: ['clip.prepare', 'snapshot.render'] },
  { id: 'delivery', after: ['sample'], capabilities: ['qc.inspect', 'delivery.package'] },
] as const;
/** The route this trial project publishes first: the accent is the teal one. */
const ROUTE_V1: WorkflowRouteDefinition = {
  title: '先讲关键证据',
  narrative: 'evidence_first',
  chart_accent: 'teal',
  nodes: ROUTE_NODES,
};
/** The one adjusted parameter: the same route with the amber accent. */
const ROUTE_V2: WorkflowRouteDefinition = { ...ROUTE_V1, chart_accent: 'amber' };
/** The documented accent target: the PMI bar and the number that reads it. */
const ACCENT_TARGET: WorkflowChartAccentTarget = {
  scene_id: NL007_PMI_SCENE.scene_id,
  layer_id: 'production',
  primitive_indices: [1, 2],
};
/** Two shots of 900 frames are the registered 1800-frame minimum of the short film. */
const SHOT_FRAMES = 900;
/** The one paragraph both real NL-007 scenes belong to. */
const TRIAL_PARAGRAPH = 'p-nl007-c04';

/**
 * The real scene, taken into this trial project: its own duration, and no timing
 * binding — this film has its own narration and its own cue grid, so the binding of
 * the frozen NL-007 film would be stale here by construction.
 */
function trialScene(scene: ExplainerScene): ExplainerScene {
  const { timing_binding: _stale, ...rest } = scene;
  return { ...rest, duration_frames: SHOT_FRAMES };
}

/** The trial board: the two real NL-007 scenes and their two real shots. */
const trialBoard = (assetId: string): Storyboard => ({
  kind: 'storyboard',
  fps: 30,
  shots: [
    {
      shot_id: NL007_PMI_SCENE.shot_id,
      paragraph_id: TRIAL_PARAGRAPH,
      asset_id: assetId,
      duration_frames: SHOT_FRAMES,
      caption: '制造业生产指数五十点五，新订单四十九点四。',
      concept_text: '',
    },
    {
      shot_id: NL007_CONTROL_SCENE.shot_id,
      paragraph_id: TRIAL_PARAGRAPH,
      asset_id: assetId,
      duration_frames: SHOT_FRAMES,
      caption: '中国居民消费价格同比百分之零点七。',
      concept_text: '',
    },
  ],
  explainer_scenes: [trialScene(NL007_PMI_SCENE), trialScene(NL007_CONTROL_SCENE)],
});

/** Every path at which two JSON values differ. */
function diffPaths(left: unknown, right: unknown, path = ''): string[] {
  if (Array.isArray(left) && Array.isArray(right)) {
    const out: string[] = [];
    for (let index = 0; index < Math.max(left.length, right.length); index += 1) {
      out.push(...diffPaths(left[index], right[index], `${path}[${index}]`));
    }
    return out;
  }
  const isRecord = (value: unknown): value is Record<string, unknown> =>
    typeof value === 'object' && value !== null && !Array.isArray(value);
  if (isRecord(left) && isRecord(right)) {
    const out: string[] = [];
    const keys = [...new Set([...Object.keys(left), ...Object.keys(right)])].sort();
    for (const key of keys) out.push(...diffPaths(left[key], right[key], path ? `${path}.${key}` : key));
    return out;
  }
  return JSON.stringify(left) === JSON.stringify(right) ? [] : [path];
}

/** The outcome of one deliberate operation: the value, or the refusal that stopped it. */
type Outcome<T> = { ok: true; value: T } | { ok: false; code: string; message: string };

async function attempt<T>(work: () => Promise<T>): Promise<Outcome<T>> {
  try {
    return { ok: true, value: await work() };
  } catch (error) {
    const refused = error as { code?: unknown; message?: unknown };
    return {
      ok: false,
      code: typeof refused.code === 'string' ? refused.code : 'UNKNOWN',
      message: typeof refused.message === 'string' ? refused.message : String(error),
    };
  }
}

it.runIf(process.env.NARRALENS_ISOLATED_ROUTE_REEXPORT === '1')(
  'reuses a published route, adjusts one chart accent, and re-exports a new artifact from the saved binding after a cold Host rebuild',
  async () => {
    const facts: Record<string, unknown> = {};
    const f = await createdProjectFixture({ localInputs: true, nativeStage: { width: 320, height: 180 }, title: 'choice' });
    let reopened: NarralensHost | undefined;
    let closed = false;
    try {
      const meta = (id: string) => ({ idempotency_key: id, correlation_id: id });
      const sleep = (ms: number) => new Promise<void>(done => setTimeout(done, ms));

      /** The dispatcher, bound to one Host instance and its two principals. */
      const caller = (app: CreationApplication, principals: { driver: AgentPrincipal; ui: AgentPrincipal }) =>
        async <K extends keyof ApplicationPorts>(
          id: K,
          input: Parameters<ApplicationPorts[K]>[0],
          ui = false,
        ): Promise<Awaited<ReturnType<ApplicationPorts[K]>>> =>
          validateAgentRouteOutput(
            id,
            await app.dispatcher.invoke(id, validateAgentRouteInput(id, input), ui ? principals.ui : principals.driver),
          );

      /** The Host's own HTTP surface, with the same two channels the workbench uses. */
      const http = (
        host: NarralensHost,
        app: CreationApplication,
        principals: { driver: { token: string }; ui: { token: string; csrf: string | null } },
      ) =>
        async (path: string, body?: unknown, human = false): Promise<Response> => {
          const headers: Record<string, string> = { Origin: host.origin };
          if (human) {
            headers.Cookie = app.auth.cookieName + '=' + principals.ui.token;
            if (principals.ui.csrf !== null) headers['X-Narralens-CSRF'] = principals.ui.csrf;
          } else {
            headers.Authorization = 'Bearer ' + principals.driver.token;
          }
          if (body !== undefined) headers['Content-Type'] = 'application/json';
          return fetch(host.origin + path, {
            method: body === undefined ? 'GET' : 'POST',
            headers,
            ...(body === undefined ? {} : { body: JSON.stringify(body) }),
          });
        };

      // The two productions and the re-export take far longer than the fixture's own
      // five-minute credentials, so this seat issues its own long-lived pair. The
      // channels and the principal are the fixture's; only the lifetime is longer.
      const SESSION_MS = 6 * 60 * 60 * 1000;
      const driverA = f.app.auth.issue({ principal_id: 'owner', channel: 'authenticated', expires_at: Date.now() + SESSION_MS });
      const uiA = f.app.auth.issue({ principal_id: 'owner', channel: 'trusted_ui', expires_at: Date.now() + SESSION_MS });
      const principalsA = { driver: driverA.principal, ui: uiA.principal };
      const requestA = http(f.host, f.app, { driver: driverA, ui: uiA });
      const call = caller(f.app, principalsA);

      // ── the one synthetic signal: a 60-second local tone, no creator narration ────────
      const ff = (args: string[]) =>
        execFileSync('ffmpeg', ['-nostdin', '-hide_banner', '-v', 'error', ...args], { timeout: 60000, windowsHide: true });
      ff(['-f', 'lavfi', '-i', 'sine=frequency=430:sample_rate=48000:duration=60', '-threads', '1', '-c:a', 'pcm_s16le', join(f.root, 'inputs', 'voice.wav')]);
      ff(['-f', 'lavfi', '-i', 'color=c=0x185a88:s=320x180:r=30:d=60', '-threads', '1', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', join(f.root, 'inputs', 'video.mp4')]);
      const uiCaller = createTrustedCallerContext({
        principal_id: 'owner',
        channel: 'trusted_ui',
        source: 'trusted_ui',
        session_ref: uiA.principal.session_ref,
      });
      const tone = await readFile(join(f.root, 'inputs', 'voice.wav'));
      const narration = await f.app.localAssets!.import(
        {
          project_id: f.projectId,
          idempotency_key: 'import-narration',
          relative_path: 'voice.wav',
          expected_sha256: createHash('sha256').update(tone).digest('hex'),
          kind: 'audio',
          source: { kind: 'generated', label: 'Locally generated diagnostic tone, no creator narration claim' },
          license: { status: 'cleared', label: 'Self-generated local noncommercial test signal only', commercial_use: false },
          recording_origin: 'synthetic',
          attestation_ref: 'diagnostic-audio',
        },
        uiCaller,
      );
      const clip = await readFile(join(f.root, 'inputs', 'video.mp4'));
      const picture = await f.app.localAssets!.import(
        {
          project_id: f.projectId,
          idempotency_key: 'import-picture',
          relative_path: 'video.mp4',
          expected_sha256: createHash('sha256').update(clip).digest('hex'),
          kind: 'video',
          source: { kind: 'generated', label: 'Locally generated flat colour clip, no creator footage claim' },
          license: { status: 'cleared', label: 'Self-generated local noncommercial test signal only', commercial_use: false },
          recording_origin: null,
          attestation_ref: 'diagnostic-video',
        },
        uiCaller,
      );

      // ── the trial project's own brief, script and boards ──────────────────────────────
      const created = f.app.creation.forProject(f.projectId)!, brief = structuredClone(created.brief);
      brief.duration_seconds = 60;
      brief.local_asset_ids = [picture.asset_id, narration.asset_id];
      brief.narration_asset_id = narration.asset_id;
      Object.assign(brief.content_brief.material_strategy, {
        asset_ids: brief.local_asset_ids,
        narration_asset_id: brief.narration_asset_id,
        rights_refs: [picture, narration].map(asset => ({ id: asset.rights_ref, version: 1, sha256: asset.registration_digest })),
      });
      const intake = await call('intake.put', { meta: meta('update'), intake_id: created.request.intake_id, base_version: 1, brief });
      const titleQuestion = await call(
        'question.put',
        {
          meta: meta('title-question'),
          intake_id: intake.intake_id,
          expected_intake_version: intake.version,
          question_id: TITLE_CANDIDATE_QUESTION_ID,
          expected_question_version: 0,
          input_digest: intake.brief_sha256,
          prompt: titleCandidatePrompt(intake.brief),
          kind: 'choice',
          choices: titleCandidateChoices(intake.brief),
          skip_allowed: true,
        },
        true,
      );
      await call(
        'question.answer.ui',
        {
          meta: meta('title-answer'),
          intake_id: intake.intake_id,
          expected_intake_version: intake.version,
          question_id: titleQuestion.question_id,
          question_version: titleQuestion.version,
          input_digest: titleQuestion.input_digest,
          expected_answer_version: 0,
          action: 'answer_choice',
          text: null,
          choice_id: titleQuestion.choices[0]!.choice_id,
          source_message_ref: null,
        },
        true,
      );
      const repo = new ProductSqliteRepository(f.host.revisions);
      const inputDigest = await repo.transaction(tx => canonicalDigest(creativeInputClosure(tx, intake.intake_id, intake.version)));
      const styleRef = await repo.transaction(tx => {
        const row = tx.list('artifact_version', { project_id: f.projectId }).find(a => a.kind === 'brief')!;
        return { id: row.artifact_id, version: row.version, sha256: row.content_digest };
      });
      const decision = await call('content.relay', {
        meta: meta('content'),
        project_id: f.projectId,
        intake_id: intake.intake_id,
        intake_version: intake.version,
        input_digest: inputDigest,
        request_id: 'route-reexport-content',
        choice: 'accept_content',
        source: 'driver_relay',
        source_message_ref: 'automated_diagnostic_not_human_approval',
      });

      const script = await call('artifact.put', {
        meta: meta('script'),
        project_id: f.projectId,
        artifact_id: null,
        base_version: 0,
        input_digest: inputDigest,
        content: { kind: 'script', paragraphs: [{ paragraph_id: TRIAL_PARAGRAPH, text: '这一段用生产指数解释变化。' }] },
        input_refs: [],
      });
      const sourceStoryboard = trialBoard(picture.asset_id);
      const tealStoryboard = applyWorkflowChartAccent(sourceStoryboard, ACCENT_TARGET, 'teal');
      const amberStoryboard = applyWorkflowChartAccent(sourceStoryboard, ACCENT_TARGET, 'amber');
      const sourceBoard = await call('artifact.put', {
        meta: meta('board-source'),
        project_id: f.projectId,
        artifact_id: null,
        base_version: 0,
        input_digest: inputDigest,
        content: sourceStoryboard,
        input_refs: [script.ref],
      });
      const tealBoard = await call('artifact.put', {
        meta: meta('board-teal'),
        project_id: f.projectId,
        artifact_id: null,
        base_version: 0,
        input_digest: inputDigest,
        content: tealStoryboard,
        input_refs: [script.ref],
      });
      const amberBoard = await call('artifact.put', {
        meta: meta('board-amber'),
        project_id: f.projectId,
        artifact_id: null,
        base_version: 0,
        input_digest: inputDigest,
        content: amberStoryboard,
        input_refs: [script.ref],
      });
      // The Host stored exactly the boards this test derived — the accent module and the
      // Host agree on the bytes, so the difference below is the accent and nothing else.
      expect(sourceBoard.ref.sha256).toBe(canonicalDigest(sourceStoryboard));
      expect(tealBoard.ref.sha256).toBe(canonicalDigest(tealStoryboard));
      expect(amberBoard.ref.sha256).toBe(canonicalDigest(amberStoryboard));

      // ── the local difference, before anything is published or rendered ────────────────
      const accentPaths = ['explainer_scenes[0].layers[2].primitives[1].fill', 'explainer_scenes[0].layers[2].primitives[2].fill'];
      expect(diffPaths(sourceStoryboard, tealStoryboard)).toEqual(accentPaths);
      expect(diffPaths(sourceStoryboard, amberStoryboard)).toEqual([]);
      expect(diffPaths(tealStoryboard, amberStoryboard)).toEqual(accentPaths);
      expect(WORKFLOW_CHART_ACCENT_FILLS.teal).toBe('#6cd9ad');
      expect(WORKFLOW_CHART_ACCENT_FILLS.amber).toBe('#f4c778');
      facts['local_difference'] = { accent_paths: accentPaths, teal_fill: WORKFLOW_CHART_ACCENT_FILLS.teal, amber_fill: WORKFLOW_CHART_ACCENT_FILLS.amber };

      // ── the route versions: one published, then the adjusted one ─────────────────────
      const route = async (operation: string, body: unknown, human = false): Promise<WorkflowRouteVersion> => {
        const response = await requestA(ROUTE_PATH + operation, body, human);
        expect(response.status, `${operation} answered ${response.status}`).toBe(200);
        return await response.json() as WorkflowRouteVersion;
      };
      const v1 = await route('save', { template_id: null, expected_version: 0, definition: ROUTE_V1, idempotency_key: 'route-v1' });
      const v1Published = await route(
        'publish',
        { template_id: v1.template_id, expected_version: v1.version, definition_sha256: v1.definition_sha256, idempotency_key: 'publish-v1' },
        true,
      );
      expect(v1Published.published).toBe(true);
      const v2 = await route('save', { template_id: v1.template_id, expected_version: v1.version, definition: ROUTE_V2, idempotency_key: 'route-v2' });
      expect(v2).toMatchObject({ version: 2, parent_version: 1, published: false });
      expect(v2.definition_sha256).not.toBe(v1.definition_sha256);
      const v2Published = await route(
        'publish',
        { template_id: v2.template_id, expected_version: v2.version, definition_sha256: v2.definition_sha256, idempotency_key: 'publish-v2' },
        true,
      );
      expect(v2Published.published).toBe(true);
      facts['routes'] = { v1: { template_id: v1.template_id, version: v1.version, definition_sha256: v1.definition_sha256 }, v2: { template_id: v2.template_id, version: v2.version, definition_sha256: v2.definition_sha256 } };

      // ── the shared production helpers ────────────────────────────────────────────────
      const terminal = async (jobId: string, host: NarralensHost, request: (path: string, body?: unknown, human?: boolean) => Promise<Response>, timeout = 600000): Promise<JobReceipt> => {
        const end = Date.now() + timeout;
        while (Date.now() < end) {
          const response = await request(`/api/agent/v1/projects/${f.projectId}/jobs/${jobId}`);
          expect(response.status, 'the Job receipt is unavailable').toBe(200);
          const job = await response.json() as JobReceipt;
          if (['succeeded', 'failed', 'cancelled', 'attention'].includes(job.state)) return job;
          await sleep(50);
        }
        throw new Error('the Job did not converge');
      };
      const readDelivery = async (request: (path: string, body?: unknown, human?: boolean) => Promise<Response>, jobId: string): Promise<Delivery> => {
        const response = await request(`/api/agent/v1/projects/${f.projectId}/delivery/${jobId}`);
        expect(response.status, 'the delivery read failed').toBe(200);
        return validateAgentRouteOutput('delivery.read', await response.json());
      };
      const downloadMedia = async (request: (path: string, body?: unknown, human?: boolean) => Promise<Response>, delivery: Delivery): Promise<string> => {
        const response = await request(`/api/ui/v1/projects/${f.projectId}/delivery/${delivery.job_id}/${delivery.download_ref}`);
        expect(response.status, 'the owner download failed').toBe(200);
        const bytes = Buffer.from(await response.arrayBuffer());
        const sha = createHash('sha256').update(bytes).digest('hex');
        expect(sha).toBe(delivery.manifest!.media_ref.sha256);
        return sha;
      };
      /** One complete production: authorize, assemble, review, adopt, resume, render. */
      const produce = async (options: {
        call: <K extends keyof ApplicationPorts>(id: K, input: Parameters<ApplicationPorts[K]>[0], ui?: boolean) => Promise<Awaited<ReturnType<ApplicationPorts[K]>>>;
        host: NarralensHost;
        request: (path: string, body?: unknown, human?: boolean) => Promise<Response>;
        run: WorkflowRun;
        boardRef: Ref;
        prefix: string;
      }): Promise<{ jobId: string; delivery: Delivery; mediaSha256: string; snapshotId: string; sourceDigest: string }> => {
        const { call, host, request, run, boardRef, prefix } = options;
        const grant = await call('workflow.run.authorize', { meta: meta(prefix + '-authorize'), project_id: f.projectId, run_id: run.run_id, scope_digest: run.scope_digest, choice: 'authorize' }, true);
        const command = {
          project_id: f.projectId,
          run_id: run.run_id,
          expected_plan_version: 1 as const,
          run_scope_digest: run.scope_digest,
          authorization_id: grant.authorization_id,
        };
        await call('workflow.run.start', { ...command, meta: meta(prefix + '-start') });
        const execution = {
          run_id: run.run_id,
          plan_version: 1 as const,
          step_id: 'sample',
          attempt: 1,
          input_digest: inputDigest,
          run_scope_digest: run.scope_digest,
          authorization_id: grant.authorization_id,
        };
        const commit = host.revisions.activeCommit(f.projectId)!;
        const assembled = await call('task.prepare', {
          meta: meta(prefix + '-assemble'),
          project_id: f.projectId,
          kind: 'assemble_draft',
          input_refs: [script.ref, boardRef],
          snapshot_id: commit.snapshot_id,
          base_revision: commit.revision,
          source_digest: commit.source_digest,
          execution,
          render_spec: null,
        });
        expect(await terminal(assembled.job_id, host, request), 'the assembly Job did not converge').toMatchObject({ state: 'succeeded' });
        let pkg: Awaited<ReturnType<ApplicationPorts['review.read']>> | undefined;
        const reviewEnd = Date.now() + 240000;
        while (Date.now() < reviewEnd) {
          const current = await call('workflow.run.read', { project_id: f.projectId, run_id: run.run_id });
          const packageId = current.gates.find(g => g.kind === 'sample')?.review_package_id;
          if (packageId !== undefined && packageId !== null) {
            pkg = await call('review.read', { project_id: f.projectId, run_id: run.run_id, package_id: packageId });
            break;
          }
          await sleep(50);
        }
        expect(pkg, 'the sample review package never appeared').toBeDefined();
        expect(pkg!.parts.length).toBeGreaterThan(0);
        const reviewed = await call('review.decide', {
          meta: meta(prefix + '-review'),
          project_id: f.projectId,
          run_id: run.run_id,
          package_id: pkg!.package_id,
          package_version: pkg!.version,
          plan_version: 1,
          input_digest: pkg!.input_digest,
          output_digest: pkg!.output_digest,
          quality_digest: pkg!.quality_digest,
          choice: 'accept_and_adopt',
          impact_id: pkg!.impact!.impact_id,
          plan_sha256: pkg!.impact!.plan_sha256,
        }, true);
        const applied = await call('change.apply', {
          meta: meta(prefix + '-adopt'),
          project_id: f.projectId,
          base_revision: commit.revision,
          source_digest: commit.source_digest,
          impact_id: pkg!.impact!.impact_id,
          approval_id: reviewed.approval!.approval_id,
          execution,
        });
        await call('workflow.run.resume', { ...command, meta: meta(prefix + '-resume') });
        const adopted = host.revisions.activeCommit(f.projectId)!;
        const rendered = await call('task.prepare', {
          meta: meta(prefix + '-render'),
          project_id: f.projectId,
          kind: 'render_snapshot',
          input_refs: [],
          snapshot_id: adopted.snapshot_id,
          base_revision: adopted.revision,
          source_digest: adopted.source_digest,
          execution: { ...execution, step_id: 'delivery' },
          render_spec: null,
          use_host_render_defaults: true,
        });
        expect(await terminal(rendered.job_id, host, request), 'the render Job did not converge').toMatchObject({ state: 'succeeded' });
        const delivery = await readDelivery(request, rendered.job_id);
        expect(delivery).toMatchObject({ state: 'ready', qc: 'passed', snapshot_id: applied.snapshot_id });
        const mediaSha256 = await downloadMedia(request, delivery);
        return { jobId: rendered.job_id, delivery, mediaSha256, snapshotId: applied.snapshot_id, sourceDigest: adopted.source_digest };
      };

      // ── the first artifact: the trial project reuses the published route ─────────────
      const bindingV1: WorkflowRouteBindingInput = {
        template_id: v1.template_id,
        version: v1.version,
        definition_sha256: v1.definition_sha256,
        source_storyboard_ref: sourceBoard.ref,
        storyboard_ref: tealBoard.ref,
        accent_target: ACCENT_TARGET,
      };
      const prepareV1: RunPrepare = {
        meta: meta('prepare-v1'),
        project_id: f.projectId,
        intake_decision_id: decision.decision_id,
        template_id: 'personal-short-film',
        template_version: 1,
        input_refs: [script.ref, tealBoard.ref],
        input_digest: inputDigest,
        style_ref: styleRef,
        content_type: 'short_film',
      };
      const run1Response = await requestA(ROUTE_PATH + 'prepare', { request: prepareV1, binding: bindingV1 });
      expect(run1Response.status, `the route prepare answered ${run1Response.status}`).toBe(200);
      const run1 = await run1Response.json() as WorkflowRun;
      expect(run1.state).toBe('ready');
      const preparedEvents = f.host.revisions.compose(db =>
        db.prepare("SELECT payload_json FROM outbox WHERE topic='workflow.run.prepared' AND project_id=?").all(f.projectId),
      );
      expect(preparedEvents).toHaveLength(1);
      expect(JSON.parse(String(preparedEvents[0]!.payload_json))).toMatchObject({
        payload: { run_id: run1.run_id, workflow_route: { ...bindingV1, chart_accent: 'teal', narrative: 'evidence_first' } },
      });
      const first = await produce({ call, host: f.host, request: requestA, run: run1, boardRef: tealBoard.ref, prefix: 'first' });
      facts['first_artifact'] = {
        run_id: run1.run_id,
        job_id: first.jobId,
        delivery_id: first.delivery.manifest!.delivery_id,
        media_sha256: first.mediaSha256,
        snapshot_id: first.snapshotId,
        source_digest: first.sourceDigest,
        board_sha256: tealBoard.ref.sha256,
      };

      // ── the cold rebuild: the same root, a new Host instance ─────────────────────────
      await f.host.close();
      closed = true;
      let appB!: CreationApplication;
      const hostB = new NarralensHost({
        catalog: new ProjectCatalog(new Map()),
        dbPath: join(f.root, 'host.sqlite'),
        snapshotsRoot: join(f.root, 'snapshots'),
        adoptionStagingRoot: join(f.root, 'stage'),
        migrationsRoot: join(f.root, 'migrations'),
        derivedRoot: join(f.root, 'derived'),
        openFilmVendorRoot: vendorRoot,
        isolatedStudioRuntimeRoot: join(f.root, 'studio-runtime'),
        agentApplication: (instance) =>
          appB = new CreationApplication(instance, {
            createdRoot: join(f.root, 'projects'),
            vendorRoot,
            nativeStage: { width: 320, height: 180 },
            localAssets: { sourceRoot: join(f.root, 'inputs'), storageRoot: join(f.root, 'local-assets') },
            worker: { pollMs: 10 },
          }),
      });
      reopened = hostB;
      await hostB.listen(0);
      const driverB = appB.auth.issue({ principal_id: 'owner', channel: 'authenticated', expires_at: Date.now() + SESSION_MS });
      const uiB = appB.auth.issue({ principal_id: 'owner', channel: 'trusted_ui', expires_at: Date.now() + SESSION_MS });
      const principalsB = { driver: driverB.principal, ui: uiB.principal };
      const requestB = http(hostB, appB, { driver: driverB, ui: uiB });
      const callB = caller(appB, principalsB);

      // The route versions survive the rebuild, field for field.
      const routeB = async (operation: string, body: unknown, human = false): Promise<WorkflowRouteVersion> => {
        const response = await requestB(ROUTE_PATH + operation, body, human);
        expect(response.status, `${operation} answered ${response.status} after the rebuild`).toBe(200);
        return await response.json() as WorkflowRouteVersion;
      };
      expect(await routeB('read', { template_id: v1.template_id, version: v1.version })).toEqual({ ...v1, published: true });
      expect(await routeB('read', { template_id: v2.template_id, version: v2.version })).toEqual({ ...v2, published: true });
      const listedResponse = await requestB(ROUTE_PATH + 'list', {});
      expect(listedResponse.status, `list answered ${listedResponse.status} after the rebuild`).toBe(200);
      const listed = await listedResponse.json() as { routes: WorkflowRouteVersion[] };
      expect(listed.routes).toEqual([{ ...v2, published: true }]);

      // The old artifact is still readable, byte for byte, from the rebuilt Host.
      const firstAgain = await readDelivery(requestB, first.jobId);
      expect(firstAgain).toMatchObject({ state: 'ready', qc: 'passed', snapshot_id: first.snapshotId });
      expect(firstAgain.manifest!.media_ref.sha256).toBe(first.delivery.manifest!.media_ref.sha256);
      expect(firstAgain.manifest!.delivery_id).toBe(first.delivery.manifest!.delivery_id);
      expect(await downloadMedia(requestB, firstAgain)).toBe(first.mediaSha256);
      facts['old_artifact_readback'] = {
        job_id: first.jobId,
        delivery_id: firstAgain.manifest!.delivery_id,
        media_sha256: firstAgain.manifest!.media_ref.sha256,
        snapshot_id: firstAgain.snapshot_id,
      };

      // ── the new artifact: the SAVED BINDING exports it after the rebuild ─────────────
      const bindingV2: WorkflowRouteBindingInput = {
        template_id: v2.template_id,
        version: v2.version,
        definition_sha256: v2.definition_sha256,
        source_storyboard_ref: sourceBoard.ref,
        storyboard_ref: amberBoard.ref,
        accent_target: ACCENT_TARGET,
      };
      const prepareV2: RunPrepare = {
        meta: meta('prepare-v2'),
        project_id: f.projectId,
        intake_decision_id: decision.decision_id,
        template_id: 'personal-short-film',
        template_version: 1,
        input_refs: [script.ref, amberBoard.ref],
        input_digest: inputDigest,
        style_ref: styleRef,
        content_type: 'short_film',
      };
      const run2Response = await requestB(ROUTE_PATH + 'prepare', { request: prepareV2, binding: bindingV2 });
      expect(run2Response.status, `the route prepare answered ${run2Response.status} after the rebuild`).toBe(200);
      const run2 = await run2Response.json() as WorkflowRun;
      expect(run2.state).toBe('ready');
      expect(run2.run_id).not.toBe(run1.run_id);
      const preparedEventsB = hostB.revisions.compose(db =>
        db.prepare("SELECT payload_json FROM outbox WHERE topic='workflow.run.prepared' AND project_id=?").all(f.projectId),
      );
      expect(preparedEventsB).toHaveLength(2);
      const secondEvent = preparedEventsB.map(row => JSON.parse(String(row.payload_json))).find(event => event.payload?.run_id === run2.run_id);
      expect(secondEvent).toMatchObject({
        payload: { run_id: run2.run_id, workflow_route: { ...bindingV2, chart_accent: 'amber', narrative: 'evidence_first' } },
      });
      const second = await produce({ call: callB, host: hostB, request: requestB, run: run2, boardRef: amberBoard.ref, prefix: 'second' });
      expect(second.jobId).not.toBe(first.jobId);
      expect(second.mediaSha256).not.toBe(first.mediaSha256);
      expect(second.delivery.manifest!.delivery_id).not.toBe(first.delivery.manifest!.delivery_id);
      expect(second.snapshotId).not.toBe(first.snapshotId);
      expect(second.sourceDigest).not.toBe(first.sourceDigest);
      facts['second_artifact'] = {
        run_id: run2.run_id,
        job_id: second.jobId,
        delivery_id: second.delivery.manifest!.delivery_id,
        media_sha256: second.mediaSha256,
        snapshot_id: second.snapshotId,
        source_digest: second.sourceDigest,
        board_sha256: amberBoard.ref.sha256,
      };

      // ── the formal re-export from the SAME adopted snapshot ──────────────────────────
      // NL-008 ACCEPTANCE_DESIGN §4.4: after the cold reopen, a formal re-export starts
      // from the same adopted snapshot, with a new deliberate user operation — a new key,
      // the next attempt of the delivery step and a fresh trusted workbench
      // authorization. The product either accepts it as a NEW Job and a second
      // publication, or it refuses it. Both are recorded here; a refusal is the gap, not
      // a failed attempt to be retried and not another project.
      const countJobs = () => hostB.revisions.compose(db => Number(db.prepare('SELECT count(*) AS n FROM job').get()?.n));
      const jobsBeforeReexport = countJobs();
      const dispatch = await attempt(async () => {
        const grant = await callB('workflow.run.authorize', { meta: meta('reexport-authorize'), project_id: f.projectId, run_id: run2.run_id, scope_digest: run2.scope_digest, choice: 'authorize' }, true);
        const command = {
          project_id: f.projectId,
          run_id: run2.run_id,
          expected_plan_version: 1 as const,
          run_scope_digest: run2.scope_digest,
          authorization_id: grant.authorization_id,
        };
        const state = await callB('workflow.run.read', { project_id: f.projectId, run_id: run2.run_id });
        if (state.state !== 'running') await callB('workflow.run.resume', { ...command, meta: meta('reexport-resume') });
        const adopted = hostB.revisions.activeCommit(f.projectId)!;
        const task = await callB('task.prepare', {
          meta: meta('reexport-render'),
          project_id: f.projectId,
          kind: 'render_snapshot',
          input_refs: [],
          snapshot_id: adopted.snapshot_id,
          base_revision: adopted.revision,
          source_digest: adopted.source_digest,
          execution: {
            run_id: run2.run_id,
            plan_version: 1 as const,
            step_id: 'delivery',
            attempt: 2,
            input_digest: inputDigest,
            run_scope_digest: run2.scope_digest,
            authorization_id: grant.authorization_id,
          },
          render_spec: null,
          use_host_render_defaults: true,
        });
        return { job_id: task.job_id, snapshot_id: adopted.snapshot_id, base_revision: adopted.revision, source_digest: adopted.source_digest };
      });
      if (dispatch.ok) {
        const reexportJob = await terminal(dispatch.value.job_id, hostB, requestB);
        expect(reexportJob.state, 'the re-export Job did not converge').toBe('succeeded');
        expect(dispatch.value.job_id).not.toBe(second.jobId);
        expect(dispatch.value.snapshot_id).toBe(second.snapshotId);
        // The delivery key is derived from the film and the configuration, so the same
        // snapshot and the same render configuration produce the SAME delivery id and
        // find the package that is already published (render-snapshot.ts: one key, one
        // package). The second delivery is therefore proven by the NEW Job and by a NEW
        // renderer binding, not by a new delivery id.
        const bindingOf = (jobId: string) => hostB.revisions.compose(db =>
          db.prepare('SELECT job_id,lease_attempt,pid,start_ticks,lease_owner FROM created_render_settlement_process WHERE job_id=? ORDER BY lease_attempt,pid').all(jobId) as { job_id: string; lease_attempt: number; pid: number; start_ticks: number; lease_owner: string }[],
        );
        const reexportBindings = bindingOf(dispatch.value.job_id);
        const secondBindings = bindingOf(second.jobId);
        facts['reexport_processes'] = { reexportBindings, secondBindings };
        // A job can bind multiple processes. Check kernel identities, including PID reuse.
        expect(secondBindings.length).toBeGreaterThan(0);
        expect(reexportBindings.length).toBeGreaterThan(0);
        for (const process of reexportBindings) {
          expect(process.job_id).toBe(dispatch.value.job_id);
          expect(secondBindings.some(old => old.pid === process.pid && old.start_ticks === process.start_ticks)).toBe(false);
        }
        const reexport = await readDelivery(requestB, dispatch.value.job_id);
        facts['reexport_delivery'] = { state: reexport.state, qc: reexport.qc, id: reexport.manifest?.delivery_id, media: reexport.manifest?.media_ref.sha256 };
        expect(reexport).toMatchObject({ state: 'ready', qc: 'passed', snapshot_id: second.snapshotId });
        expect(reexport.manifest!.delivery_id).toBe(second.delivery.manifest!.delivery_id);
        const reexportMedia = await downloadMedia(requestB, reexport);
        expect(reexportMedia, 'the re-export served other bytes than the published package').toBe(second.mediaSha256);
        facts['reexport'] = {
          accepted: true,
          job_id: dispatch.value.job_id,
          delivery_id: reexport.manifest!.delivery_id,
          media_sha256: reexportMedia,
          same_delivery_key_as_the_second_artifact: true,
          same_media_as_the_second_artifact: reexportMedia === second.mediaSha256,

          snapshot_id: dispatch.value.snapshot_id,
        };
      } else {
        const runAfterRefusal = await callB('workflow.run.read', { project_id: f.projectId, run_id: run2.run_id });
        facts['reexport'] = {
          accepted: false,
          code: dispatch.code,
          message: dispatch.message,
          jobs_before: jobsBeforeReexport,
          jobs_after: countJobs(),
          run_state_after_the_refusal: runAfterRefusal.state,
        };
        // A refusal is a refusal: it creates no Job and leaves the delivered film alone.
        expect(dispatch.code, 'the re-export was refused without a contract code').not.toBe('UNKNOWN');
        expect(countJobs()).toBe(jobsBeforeReexport);
        const stillThere = await readDelivery(requestB, second.jobId);
        expect(stillThere).toMatchObject({ state: 'ready', qc: 'passed' });
        expect(await downloadMedia(requestB, stillThere)).toBe(second.mediaSha256);
        throw new Error('Same-snapshot re-export refused: ' + dispatch.code);
      }
      // Whatever happened above, the first artifact is still readable from this Host.
      const firstFinally = await readDelivery(requestB, first.jobId);
      expect(firstFinally).toMatchObject({ state: 'ready', qc: 'passed' });
      expect(firstFinally.manifest!.media_ref.sha256).toBe(first.mediaSha256);
    } finally {
      console.log('ROUTE_REEXPORT_FACTS ' + JSON.stringify(facts));
      await reopened?.close();
      if (!closed) await f.host.close();
      rmSync(f.root, { recursive: true, force: true });
    }
  },
  3_600_000,
);
