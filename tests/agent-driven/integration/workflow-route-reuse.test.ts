import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { expect, test } from 'vitest';
import type { ApplicationPorts, RunPrepare, Storyboard } from '../../../src/contracts/agent-driven-types.js';
import { ProductSqliteRepository } from '../../../src/host/agent-driven/product-sqlite-repository.js';
import { creativeInputClosure } from '../../../src/host/creative/creative-closure.js';
import { canonicalDigest } from '../../../src/host/creative/digest.js';
import { applyWorkflowChartAccent } from '../../../src/host/creative/workflow-route-storyboard.js';
import type { WorkflowRouteDefinition, WorkflowRouteVersion } from '../../../src/host/creative/workflow-template-store.js';
import { NL007_PMI_SCENE } from '../fixtures/nl007-pmi-storyboard-fragment.js';
import { exposedToolNames } from '../../../src/mcp/registry-view.js';
import { createdProjectFixture } from './helpers/created-project-fixture.js';

const require = createRequire(import.meta.url);
const definition: WorkflowRouteDefinition = {
  title: '先讲关键证据',
  narrative: 'evidence_first',
  chart_accent: 'amber',
  nodes: [
    { id: 'definition', after: [], capabilities: [] },
    { id: 'sample', after: ['definition'], capabilities: ['clip.prepare', 'snapshot.render'] },
    { id: 'delivery', after: ['sample'], capabilities: ['qc.inspect', 'delivery.package'] },
  ],
};
const routePath = '/api/agent/v1/workflow-routes/';

test('compares, publishes and binds a real MCP route to a Host run that still requires authorization', async () => {
  const fixture = await createdProjectFixture({ localInputs: true, enableResearchProfile: true });
  const client = new Client({ name: 'workflow-route-integration', version: '1' });
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: ['--import', require.resolve('tsx/esm'), resolve('src/mcp/stdio-main.ts')],
    env: { NARRALENS_HOST_URL: fixture.host.origin, NARRALENS_HOST_TOKEN: fixture.driver.token },
    stderr: 'pipe',
  });
  const countJobs = () => fixture.host.revisions.compose(db => Number(db.prepare('SELECT count(*) AS n FROM job').get()?.n));
  try {
    await client.connect(transport);
    const names = (await client.listTools()).tools.map(tool => tool.name);
    const baselineNames = exposedToolNames();
    expect(baselineNames).toEqual(expect.arrayContaining(["narralens_chapter_index_read", "narralens_feedback_read"]));
    expect(names).toHaveLength(baselineNames.length + 4);
    expect(names.filter(name => !name.startsWith('narralens_workflow_route_')).sort()).toEqual([...baselineNames].sort());
    expect(names.filter(name => name.startsWith('narralens_workflow_route_')).sort()).toEqual([
      'narralens_workflow_route_list',
      'narralens_workflow_route_prepare',
      'narralens_workflow_route_read',
      'narralens_workflow_route_save',
    ]);

    async function invoke(operation: string, args: Record<string, unknown>) {
      const result = await client.callTool({ name: 'narralens_workflow_route_' + operation, arguments: args });
      expect(result.isError ? result.content : null).toBeNull();
      return result.structuredContent;
    }

    const jobsBefore = countJobs();
    const [firstStage, secondStage, thirdStage] = definition.nodes;
    const graphFailures = [
      { reason: 'capability_not_registered', message: '路线包含尚未注册的能力', nodes: [{ ...firstStage!, capabilities: ['unknown.capability'] }, secondStage, thirdStage] },
      { reason: 'after_dependency_missing', message: '路线引用了缺失的前置节点', nodes: [firstStage, { ...secondStage!, after: ['missing'] }, thirdStage] },
      { reason: 'dependency_cycle', message: '路线包含循环依赖', nodes: [{ ...firstStage!, after: ['delivery'] }, secondStage, thirdStage] },
    ];
    for (const { reason, message, nodes } of graphFailures) {
      const response = await fixture.request(routePath + 'save', {
        template_id: null, expected_version: 0, definition: { ...definition, nodes }, idempotency_key: reason,
      });
      expect(response.status).toBe(400);
      expect(await response.json()).toMatchObject({ code: 'INVALID_REQUEST', message });
    }
    expect(await invoke('list', {})).toEqual({ routes: [] });

    const v1 = await invoke('save', { template_id: null, expected_version: 0, definition, idempotency_key: 'first' }) as unknown as WorkflowRouteVersion;
    const other = await invoke('save', {
      template_id: null, expected_version: 0, idempotency_key: 'other',
      definition: { ...definition, title: '先解释概念', narrative: 'concept_first' },
    }) as unknown as WorkflowRouteVersion;
    expect(other.template_id).not.toBe(v1.template_id);
    expect(await invoke('list', {})).toEqual({ routes: expect.arrayContaining([v1, other]) });

    const publication = { template_id: v1.template_id, expected_version: 1, definition_sha256: v1.definition_sha256, idempotency_key: 'publish-first' };
    const denied = await fixture.request(routePath + 'publish', publication);
    expect(denied.ok).toBe(false);
    expect(await invoke('read', { template_id: v1.template_id, version: 1 })).toEqual(v1);

    const first = await fixture.request(routePath + 'publish', publication, true);
    expect(await first.json()).toEqual({ ...v1, published: true });
    expect(first.status).toBe(200);
    const change = {
      template_id: v1.template_id, expected_version: 1, idempotency_key: 'change-accent',
      definition: { ...definition, chart_accent: 'teal' },
    };
    const v2 = await invoke('save', change) as unknown as WorkflowRouteVersion;
    expect(v2).toMatchObject({ version: 2, parent_version: 1, published: false, definition: change.definition });
    expect(v2.definition_sha256).not.toBe(v1.definition_sha256);
    const stale = await fixture.request(routePath + 'save', { ...change, idempotency_key: 'stale-revision' });
    expect(stale.status).toBe(409);

    const second = await fixture.request(routePath + 'publish', {
      ...publication, expected_version: 2, definition_sha256: v2.definition_sha256, idempotency_key: 'publish-second',
    }, true);
    expect(await second.json()).toEqual({ ...v2, published: true });
    expect(second.status).toBe(200);
    expect(await invoke('read', { template_id: v1.template_id, version: 1 })).toEqual({ ...v1, published: true });
    expect(countJobs()).toBe(jobsBefore);

    const project_id = fixture.projectId;
    const repo = new ProductSqliteRepository(fixture.host.revisions);
    const intakeId = fixture.app.creation.forProject(project_id)!.request.intake_id;
    const { inputDigest, styleRef } = await repo.transaction(tx => {
      const brief = tx.list('artifact_version', { project_id }).find(row => row.kind === 'brief')!;
      return {
        inputDigest: canonicalDigest(creativeInputClosure(tx, intakeId, 1)),
        styleRef: { id: brief.artifact_id, version: brief.version, sha256: brief.content_digest },
      };
    });
    const meta = (id: string) => ({ idempotency_key: id, correlation_id: id });
    async function author<K extends 'artifact.put' | 'content.relay'>(op: K, input: Parameters<ApplicationPorts[K]>[0]) {
      return fixture.app.dispatcher.invoke(op, input, fixture.driver.principal);
    }

    // Reuse the real NL-007 chart scene with the fixture's standalone script and shot.
    const scene = NL007_PMI_SCENE;
    const script = await author('artifact.put', {
      meta: meta('script'), project_id, artifact_id: null, base_version: 0, input_digest: inputDigest,
      input_refs: [], content: { kind: 'script', paragraphs: [{ paragraph_id: scene.paragraph_id, text: '这一段用生产指数解释变化。' }] },
    });
    const source: Storyboard = {
      kind: 'storyboard', fps: 30,
      shots: [{ shot_id: scene.shot_id, paragraph_id: scene.paragraph_id, asset_id: null,
        duration_frames: scene.duration_frames, caption: '生产指数', concept_text: '' }],
      explainer_scenes: [{ ...scene, timing_binding: { ...scene.timing_binding!, shot_start_frame: 0 } }],
    };
    const accent_target = { scene_id: scene.scene_id, layer_id: 'production', primitive_indices: [1, 2] };
    const variants = await Promise.all([source, applyWorkflowChartAccent(source, accent_target, 'teal')].map((content, index) =>
      author('artifact.put', { meta: meta('board-' + index), project_id, artifact_id: null, base_version: 0,
        input_digest: inputDigest, input_refs: [script.ref], content })));
    const [before, after] = variants;
    const decision = await author('content.relay', {
      meta: meta('content'), project_id, intake_id: intakeId, intake_version: 1, input_digest: inputDigest,
      request_id: 'route-fixture-content', choice: 'accept_content', source: 'driver_relay',
      source_message_ref: 'automated-integration-fictional-approval',
    });
    const prepare: RunPrepare = {
      meta: meta('prepare'), project_id, intake_decision_id: decision.decision_id,
      template_id: 'personal-short-film', template_version: 1, input_refs: [script.ref, after!.ref],
      input_digest: inputDigest, style_ref: styleRef, content_type: 'short_film',
    };
    const binding = { template_id: v2.template_id, version: v2.version, definition_sha256: v2.definition_sha256,
      source_storyboard_ref: before!.ref, storyboard_ref: after!.ref, accent_target };
    const wrongStoryboard = await fixture.request(routePath + 'prepare', { request: prepare,
      binding: { ...binding, storyboard_ref: before!.ref } });
    expect(wrongStoryboard.status).toBe(409);
    expect(await wrongStoryboard.json()).toMatchObject({ code: 'REVIEW_STALE' });
    const run = await invoke('prepare', { request: prepare, binding }) as unknown as { run_id: string; scope_digest: string };
    expect(run).toMatchObject({ state: 'ready' });
    expect(await invoke('prepare', { request: prepare, binding })).toEqual(run);
    const events = fixture.host.revisions.compose(db => db.prepare(
      "SELECT payload_json FROM outbox WHERE topic='workflow.run.prepared' AND project_id=?",
    ).all(project_id));
    expect(events).toHaveLength(1);
    expect(JSON.parse(String(events[0]?.payload_json))).toMatchObject({
      payload: { run_id: run.run_id, workflow_route: { ...binding, chart_accent: 'teal', narrative: 'evidence_first' } },
    });
    const deniedRun = await fixture.request('/api/agent/v1/projects/' + project_id + '/runs/' + run.run_id + '/start', {
      meta: meta('denied-start'), expected_plan_version: 1, run_scope_digest: run.scope_digest,
      authorization_id: 'missing-grant',
    });
    expect(deniedRun.status).toBe(428);
    expect(await deniedRun.json()).toMatchObject({ code: 'RUN_SCOPE_REQUIRED' });
    expect(countJobs()).toBe(jobsBefore);
  } finally {
    await client.close();
    await fixture.close();
  }
}, 60_000);
