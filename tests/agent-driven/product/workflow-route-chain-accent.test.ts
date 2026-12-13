/**
 * D-02, round 4 and 5 — the authored causal label through a real storyboard publication.
 *
 * The independent review of round 3 asked for the production wiring, not a fixture: the
 * authored label has to reach the real Storyboard publication and the real chart-accent
 * derivation, because that derivation is the only place in the Host where a storyboard is
 * produced from another storyboard (`workflow-route-binding.ts`).
 *
 * Round 5 closes that finding at the publication itself. The board the author publishes names
 * the node the argument is about in the scene's own reveal plan — the group of one embed the
 * plan highlights — and the Host completes the authoring when the storyboard is published:
 * it reads that node's own label out of the source and writes it into the explicit semantic
 * role layer the chart accent may target. The driver writes no geometry and no wording.
 *
 * This test therefore does what an author does, through the real Host:
 *   - the real NL-004 chain scene is published as a real storyboard artifact (`artifact.put`),
 *     with the selected node in the scene's own plan;
 *   - the published storyboard carries the label the Host authored from the source;
 *   - the driver's accent variant of that published storyboard is published as a second real
 *     storyboard artifact;
 *   - the content is accepted (`content.relay`) and a real run is prepared against a
 *     published workflow route (`workflow.route.prepare`).
 *
 * The prepare step is the production proof: the Host re-derives the accented storyboard from
 * the published source storyboard with the published accent target and the route's own accent
 * colour, and refuses to start a run whose second storyboard is not that derivation. A board
 * that only passes a fixture cannot get past it.
 *
 * Nothing here renders a video or starts a browser.
 */
import { expect, test } from 'vitest';
import type { ApplicationPorts, RunPrepare, Storyboard } from '../../../src/contracts/agent-driven-types.js';
import { ProductSqliteRepository } from '../../../src/host/agent-driven/product-sqlite-repository.js';
import { creativeInputClosure } from '../../../src/host/creative/creative-closure.js';
import { canonicalDigest } from '../../../src/host/creative/digest.js';
import { NL004_CHAIN_SCENE, NL004_CHAIN_SCENE_ID, NL004_FRAGMENT_BOARD } from '../fixtures/nl004-causal-storyboard-fragment.js';
import { createdProjectFixture } from '../integration/helpers/created-project-fixture.js';

const routePath = '/api/agent/v1/workflow-routes/';
const definition = {
  title: '先讲因果链',
  narrative: 'evidence_first',
  chart_accent: 'teal',
  nodes: [
    { id: 'definition', after: [], capabilities: [] },
    { id: 'sample', after: ['definition'], capabilities: ['clip.prepare', 'snapshot.render'] },
    { id: 'delivery', after: ['sample'], capabilities: ['qc.inspect', 'delivery.package'] },
  ],
};

/** The layer of the real chain scene that carries the source-owned diagram. */
const ART_LAYER_ID = 'art';
/** The explicit semantic role the chart accent may target in a chain scene. */
const ARGUMENT_LAYER_ID = 'argument-label';
/** The source's own group of the node the argument is about. */
const ARGUMENT_GROUP_ID = 'node-production';
/** The accent the published route carries — the palette the App shows. */
const TEAL = '#6cd9ad';

/**
 * The chain scene as the author writes it: the real archived scene, with the node the
 * argument is about selected in the scene's own plan.
 */
function authorScene() {
  const steps = NL004_CHAIN_SCENE.reveal_steps.map((step) => ({ ...step }));
  const emphasis = { action: 'highlight' as const, layer_id: ART_LAYER_ID, group_id: ARGUMENT_GROUP_ID,
    start_frame: 132, end_frame: 232 };
  const at = steps.findIndex((step) => step.start_frame >= emphasis.start_frame);
  steps.splice(at < 0 ? steps.length : at, 0, emphasis);
  return { ...NL004_CHAIN_SCENE, reveal_steps: steps };
}

/** The driver's accent variant: the published board with that one fill changed. */
function accentVariant(board: Storyboard): Storyboard {
  return {
    ...board,
    explainer_scenes: board.explainer_scenes!.map((scene) => ({
      ...scene,
      layers: scene.layers.map((layer) => layer.layer_id !== ARGUMENT_LAYER_ID ? layer : {
        ...layer,
        primitives: layer.primitives.map((primitive, index) =>
          index === 0 && primitive.kind === 'text' ? { ...primitive, fill: TEAL } : primitive),
      }),
    })),
  };
}

/** The chain scene of the board. */
const sceneOf = (board: Storyboard) =>
  board.explainer_scenes!.find((scene: any) => scene.scene_id === NL004_CHAIN_SCENE_ID)!;
/** The one layer of that scene. */
const layerOf = (board: Storyboard, layerId: string) =>
  sceneOf(board).layers.find((layer: any) => layer.layer_id === layerId)!;
/** The one text primitive of that layer. */
const textOf = (board: Storyboard, layerId: string) => {
  const primitive = layerOf(board, layerId).primitives[0]!;
  if (primitive.kind !== 'text') throw new Error(`the layer ${layerId} must carry a text primitive`);
  return primitive;
};
/** The one source embed of that layer. */
const embedOf = (board: Storyboard, layerId: string) => {
  const primitive = layerOf(board, layerId).primitives[0]!;
  if (primitive.kind !== 'svg_group') throw new Error(`the layer ${layerId} must carry a source embed`);
  return primitive;
};

test('publishes the authored chain label and binds it to a real workflow route run', async () => {
  const fixture = await createdProjectFixture({ localInputs: true, enableResearchProfile: true });
  try {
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

    // The board the author publishes: the real chain scene with the selected node in the
    // scene's own plan, and the real paragraph the scene belongs to.
    const chain = authorScene();
    const source: Storyboard = {
      kind: 'storyboard',
      fps: 30,
      shots: [{ shot_id: chain.shot_id, paragraph_id: chain.paragraph_id, asset_id: null,
        duration_frames: chain.duration_frames, caption: '因果链', concept_text: '' }],
      explainer_scenes: [{ ...chain, timing_binding: { ...chain.timing_binding!, shot_start_frame: 0 } }],
    };
    const accent_target = { scene_id: NL004_CHAIN_SCENE_ID, layer_id: ARGUMENT_LAYER_ID, primitive_indices: [0] };

    const script = await author('artifact.put', {
      meta: meta('script'), project_id, artifact_id: null, base_version: 0, input_digest: inputDigest,
      input_refs: [],
      content: { kind: 'script', paragraphs: [{ paragraph_id: chain.paragraph_id, text: '这一段用因果链解释变化。' }] },
    });
    // What the author publishes: the real chain scene, with the node the argument is about
    // selected in the scene's own plan — and no authored label of its own.
    expect(sceneOf(source).layers.map((layer: any) => layer.layer_id)).toEqual(['readability-panel', 'art', 'question']);
    expect(sceneOf(source).layers.some((layer: any) => layer.layer_id === ARGUMENT_LAYER_ID)).toBe(false);

    const before = await author('artifact.put', { meta: meta('board-0'), project_id, artifact_id: null,
      base_version: 0, input_digest: inputDigest, input_refs: [script.ref], content: source });

    // The Host completed the authoring when the storyboard was published: the label of the
    // selected source node is in the explicit semantic role, with the source's own geometry.
    const produced = before.content as Storyboard;
    const label = layerOf(produced, ARGUMENT_LAYER_ID);
    expect(label).toBeDefined();
    expect(textOf(produced, ARGUMENT_LAYER_ID)).toEqual({
      kind: 'text', x: 33084, y: 42845, font_size: 4748, text: '装备数量', fill: '#ffffff', anchor: 'middle',
    });
    expect(label.claim_ids).toEqual(['claim']);
    // The base diagram keeps its own bytes and its own alpha in the published board.
    const embed = embedOf(produced, ART_LAYER_ID);
    const archivedEmbed = embedOf(NL004_FRAGMENT_BOARD as Storyboard, ART_LAYER_ID);
    expect(embed.svg).toBe(archivedEmbed.svg);
    expect(embed.source_sha256).toBe(archivedEmbed.source_sha256);
    expect(embed.output_sha256).toBe(archivedEmbed.output_sha256);

    // The driver's accent variant of the published storyboard.
    const after = await author('artifact.put', { meta: meta('board-1'), project_id, artifact_id: null,
      base_version: 0, input_digest: inputDigest, input_refs: [script.ref], content: accentVariant(produced) });

    // The published bytes are the produced board and its accent variant.
    const published = await repo.transaction(tx => ({
      before: tx.get('artifact_version', { project_id, artifact_id: before!.ref.id, version: before!.ref.version })!.content_json,
      after: tx.get('artifact_version', { project_id, artifact_id: after!.ref.id, version: after!.ref.version })!.content_json,
    })) as { before: Storyboard; after: Storyboard };
    expect(sceneOf(published.before).layers.length).toBe(4);
    expect(sceneOf(published.after).layers.length).toBe(4);
    expect(textOf(published.after, ARGUMENT_LAYER_ID).text).toBe('装备数量');
    expect(textOf(published.after, ARGUMENT_LAYER_ID).fill).toBe(TEAL);
    // The published board is the one the Host authored: its digest is the digest of its content.
    expect(canonicalDigest(published.before)).toBe(before.ref.sha256);

    const decision = await author('content.relay', {
      meta: meta('content'), project_id, intake_id: intakeId, intake_version: 1, input_digest: inputDigest,
      request_id: 'route-chain-content', choice: 'accept_content', source: 'driver_relay',
      source_message_ref: 'automated-integration-fictional-approval',
    });
    const prepare: RunPrepare = {
      meta: meta('prepare'), project_id, intake_decision_id: decision.decision_id,
      template_id: 'personal-short-film', template_version: 1, input_refs: [script.ref, after!.ref],
      input_digest: inputDigest, style_ref: styleRef, content_type: 'short_film',
    };
    const saved = await fixture.request(routePath + 'save', {
      template_id: null, expected_version: 0, definition, idempotency_key: 'chain-route',
    });
    expect(saved.status).toBe(200);
    const route = await saved.json() as { template_id: string; version: number; definition_sha256: string };
    const publishedRoute = await fixture.request(routePath + 'publish', {
      template_id: route.template_id, expected_version: route.version, definition_sha256: route.definition_sha256,
      idempotency_key: 'chain-route-publish',
    }, true);
    expect(publishedRoute.status).toBe(200);

    const binding = { template_id: route.template_id, version: route.version, definition_sha256: route.definition_sha256,
      source_storyboard_ref: before!.ref, storyboard_ref: after!.ref, accent_target };
    // A storyboard that is not the accent derivation of the published source is refused.
    const wrong = await fixture.request(routePath + 'prepare', {
      request: prepare, binding: { ...binding, storyboard_ref: before!.ref },
    });
    expect(wrong.status).toBe(409);
    expect(await wrong.json()).toMatchObject({ code: 'REVIEW_STALE' });

    const run = await fixture.request(routePath + 'prepare', { request: prepare, binding });
    expect(run.status).toBe(200);
    const prepared = await run.json() as { state: string; run_id: string; scope_digest: string };
    expect(prepared.state).toBe('ready');
    const events = fixture.host.revisions.compose(db => db.prepare(
      "SELECT payload_json FROM outbox WHERE topic='workflow.run.prepared' AND project_id=?",
    ).all(project_id));
    expect(events).toHaveLength(1);
    expect(JSON.parse(String(events[0]?.payload_json))).toMatchObject({
      payload: { run_id: prepared.run_id, workflow_route: { ...binding, chart_accent: 'teal' } },
    });
  } finally {
    await fixture.close();
  }
}, 120_000);
