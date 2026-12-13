import { expect, test } from 'vitest';
import type {
  ApplicationPorts, RunAuthorization, RunPrepare, Storyboard, WorkflowRun,
} from '../../../src/contracts/agent-driven-types.js';
import { ProductSqliteRepository } from '../../../src/host/agent-driven/product-sqlite-repository.js';
import { creativeInputClosure } from '../../../src/host/creative/creative-closure.js';
import { canonicalDigest } from '../../../src/host/creative/digest.js';
import { applyWorkflowChartAccent } from '../../../src/host/creative/workflow-route-storyboard.js';
import type {
  WorkflowRouteDefinition, WorkflowRouteVersion,
} from '../../../src/host/creative/workflow-template-store.js';
import { NL007_PMI_SCENE } from '../fixtures/nl007-pmi-storyboard-fragment.js';
import { createdProjectFixture } from './helpers/created-project-fixture.js';

const routePath = '/api/agent/v1/workflow-routes/';
const definition: WorkflowRouteDefinition = {
  title: '原路线重点色',
  narrative: 'evidence_first',
  chart_accent: 'teal',
  nodes: [
    { id: 'definition', after: [], capabilities: [] },
    { id: 'sample', after: ['definition'], capabilities: ['clip.prepare', 'snapshot.render'] },
    { id: 'delivery', after: ['sample'], capabilities: ['qc.inspect', 'delivery.package'] },
  ],
};
const meta = (id: string) => ({ idempotency_key: id, correlation_id: id });

test('a running workflow keeps its exact route, execution scope and inputs across the next publication', async () => {
  const fixture = await createdProjectFixture({ localInputs: true, enableResearchProfile: true });
  const project_id = fixture.projectId;
  async function post<T>(path: string, body: unknown, trusted = false): Promise<T> {
    const reply = await fixture.request(path, body, trusted);
    const data = await reply.json() as T;
    expect(reply.status, path + ' ' + JSON.stringify(data)).toBe(200);
    return data;
  }
  async function author<K extends 'artifact.put' | 'content.relay'>(op: K, input: Parameters<ApplicationPorts[K]>[0]) {
    return fixture.app.dispatcher.invoke(op, input, fixture.driver.principal);
  }
  try {
    const v1 = await post<WorkflowRouteVersion>(routePath + 'save', {
      template_id: null, expected_version: 0, definition, idempotency_key: 'first',
    });
    await post(routePath + 'publish', {
      template_id: v1.template_id, expected_version: v1.version, definition_sha256: v1.definition_sha256,
      idempotency_key: 'publish-first',
    }, true);

    const repo = new ProductSqliteRepository(fixture.host.revisions);
    const intake_id = fixture.app.creation.forProject(project_id)!.request.intake_id;
    const { input_digest, style_ref } = await repo.transaction(tx => {
      const brief = tx.list('artifact_version', { project_id }).find(row => row.kind === 'brief')!;
      return {
        input_digest: canonicalDigest(creativeInputClosure(tx, intake_id, 1)),
        style_ref: { id: brief.artifact_id, version: brief.version, sha256: brief.content_digest },
      };
    });
    const scene = NL007_PMI_SCENE;
    const script = await author('artifact.put', {
      meta: meta('script'), project_id, artifact_id: null, base_version: 0, input_digest, input_refs: [],
      content: { kind: 'script', paragraphs: [{ paragraph_id: scene.paragraph_id, text: '这一段说明生产指数。' }] },
    });
    const board: Storyboard = {
      kind: 'storyboard', fps: 30,
      shots: [{
        shot_id: scene.shot_id, paragraph_id: scene.paragraph_id, asset_id: null,
        duration_frames: scene.duration_frames, caption: '生产指数', concept_text: '',
      }],
      explainer_scenes: [{ ...scene, timing_binding: { ...scene.timing_binding!, shot_start_frame: 0 } }],
    };
    const accent_target = { scene_id: scene.scene_id, layer_id: 'production', primitive_indices: [1, 2] };
    const storeBoard = (content: Storyboard, key: string) => author('artifact.put', {
      meta: meta(key), project_id, artifact_id: null, base_version: 0, input_digest, input_refs: [script.ref], content,
    });
    const source = await storeBoard(board, 'source-board');
    const edited = await storeBoard(applyWorkflowChartAccent(board, accent_target, definition.chart_accent), 'bound-board');
    const decision = await author('content.relay', {
      meta: meta('content'), project_id, intake_id, intake_version: 1, input_digest,
      request_id: 'pinned-route-test', choice: 'accept_content', source: 'driver_relay',
      source_message_ref: 'automated-integration-test',
    });
    const input_refs = [script.ref, edited.ref];
    const request: RunPrepare = {
      meta: meta('prepare'), project_id, intake_decision_id: decision.decision_id,
      template_id: 'personal-short-film', template_version: 1, input_refs,
      input_digest, style_ref, content_type: 'short_film',
    };
    const binding = {
      template_id: v1.template_id, version: v1.version, definition_sha256: v1.definition_sha256,
      source_storyboard_ref: source.ref, storyboard_ref: edited.ref, accent_target,
    };
    const prepared = await post<WorkflowRun>(routePath + 'prepare', { request, binding });
    const runPath = '/api/agent/v1/projects/' + project_id + '/runs/' + prepared.run_id;
    const grant = await post<RunAuthorization>(runPath + '/authorization', {
      meta: meta('authorize'), scope_digest: prepared.scope_digest, choice: 'authorize',
    }, true);
    const running = await post<WorkflowRun>(runPath + '/start', {
      meta: meta('start'), expected_plan_version: 1, run_scope_digest: prepared.scope_digest,
      authorization_id: grant.authorization_id,
    });
    expect(running.state).toBe('running');

    const v2 = await post<WorkflowRouteVersion>(routePath + 'save', {
      template_id: v1.template_id, expected_version: v1.version,
      definition: { ...definition, chart_accent: 'amber' }, idempotency_key: 'revise',
    });
    expect(v2.definition_sha256).not.toBe(v1.definition_sha256);
    const published = await post<WorkflowRouteVersion>(routePath + 'publish', {
      template_id: v2.template_id, expected_version: v2.version, definition_sha256: v2.definition_sha256,
      idempotency_key: 'publish-second',
    }, true);
    expect(published).toMatchObject({ version: 2, published: true });

    const readback = await fixture.request(runPath);
    expect(readback.status).toBe(200);
    const afterPublication = await readback.json() as WorkflowRun;
    expect(afterPublication).toMatchObject({
      run_id: running.run_id, state: 'running', scope_digest: running.scope_digest,
      scope: running.scope, authorization: { authorization_id: grant.authorization_id, scope_digest: running.scope_digest },
    });
    expect(await post(routePath + 'prepare', { request, binding })).toEqual(prepared);
    const preparedEvents = fixture.host.revisions.compose(db => db.prepare(
      "SELECT payload_json FROM outbox WHERE topic='workflow.run.prepared' AND project_id=?",
    ).all(project_id));
    expect(preparedEvents).toHaveLength(1);
    expect(JSON.parse(String(preparedEvents[0]?.payload_json))).toMatchObject({
      payload: {
        run_id: running.run_id, input_refs,
        workflow_route: { ...binding, chart_accent: 'teal' },
      },
    });
  } finally {
    await fixture.close();
  }
}, 60_000);
