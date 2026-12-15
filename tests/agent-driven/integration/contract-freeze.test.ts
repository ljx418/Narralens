import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { validateAgentDefinition, validateAgentRouteInput, agentRoutes } from '../../../src/contracts/agent-driven-validator.js';
import { AGENT_ROUTE_IDS, exposedToolNames, routeByToolName } from '../../../src/mcp/registry-view.js';
import { createHostApplicationPorts } from '../../../src/mcp/host-application-ports.js';
import { readFile } from 'node:fs/promises';
import { parseConversationBrief, prepareConversationBrief } from '../../../src/host/creative/conversation-brief-import.js';

/**
 * The approved A runtime contracts.
 *
 * CREATIVE-CUES-001 moved the byte-equality gate from the historical CP-A0 copy to
 * the current approved copy (docs/execution/creative-cues-v1/contracts.schema.json).
 * The historical copy is NOT rewritten: its fixed digest is asserted here, so the
 * old evidence stays exactly as it was. The old wire vectors keep their number and
 * their verdicts, and the field-by-field comparison against the snapshot taken
 * before this change proves that only the Storyboard and the new SubtitleCue
 * definition changed.
 *
 * NL-013 (MAJOR 6) added four additive routes to the registry and the reviewed
 * chapter-feedback contract spelling to the shared schema. The freeze below is
 * therefore split in two:
 *
 * - the HISTORICAL freeze: the 31 CP-A0 routes keep their bytes and their order,
 *   the historical registry copy and the historical schema copies are pinned by
 *   their own digests and are never rewritten;
 * - the ADDITIVE appendix: the four NL-013 routes are appended, exact, unique and
 *   registered, and the shared schema differs from the approved candidate in
 *   exactly the enumerated additions and nothing else.
 *
 * NL-013 B2 adds one more additive contract change on top of that appendix, and MAIN
 * (NL013_B2_R2_MAIN_CONFLICT_RULING_R1.md, C-1 and C-2) ruled exactly two things on it:
 *
 * - C-1: `Instance.contract_version` may grow by the explicitly reviewed spelling
 *   `cp-a0-r4+research-partition-v1` and by nothing else. The guard keeps naming the
 *   allowed additions one by one - no prefix match, no implicit extension, no other
 *   version;
 * - C-2: `$defs/ResearchInputs` may differ from the frozen baseline in exactly one
 *   property, the optional `chapter_partition`, whose schema is the B2 contract
 *   definition. Every other property, constraint and definition stays field-by-field
 *   identical to the frozen baseline.
 *
 * The frozen candidate copy is NOT rewritten to admit them: it keeps its own digest, so
 * the guard reads the change as a delta of the runtime schema over that frozen copy.
 *
 * Nothing here asserts that all 35 routes were frozen historically: they were not.
 */
const SCENE_SCHEMA = 'docs/execution/nl-004-native-integration/contracts.schema.json';
const VECTOR_SCHEMA = 'docs/execution/nl-004-vector-adapter/contracts.schema.json';
const TIMING_SCHEMA = 'docs/execution/nl-004-vector-adapter/timing/contracts.schema.json';
const CURRENT_SCHEMA = 'docs/execution/nl-004-vector-adapter/motion/contracts.schema.json';
const BEFORE_NL004_SCHEMA = 'docs/execution/nl-004-native-integration/before-schema.json';
const CREATIVE_CUES_SCHEMA = 'docs/execution/creative-cues-v1/contracts.schema.json';
const BEFORE_SCHEMA = 'docs/execution/creative-cues-v1/before-schema.json';
const CP_A0_SCHEMA = 'docs/agent-driven-v1/cp-a0/contracts.schema.json';
const CP_A0_SCHEMA_SHA256 = '088a451e9646199618261a6cc95a84e3767dbf4cc87004f3e5995dda86b60964';
/** The approved candidate copy the runtime schema was byte-identical to before NL-013. */
const APPROVED_SCHEMA_CANDIDATE = 'docs/execution/nl-004-vector-adapter/motion/contracts.schema.json';
const APPROVED_SCHEMA_CANDIDATE_SHA256 = 'b852c6a287e968ada235adabe12e6d6d1cd45505b8e586dc81fd4cb7b0ee7d1c';
/** The historical CP-A0 registry copy: the 31 frozen routes, and nothing else. */
const HISTORICAL_REGISTRY = 'docs/agent-driven-v1/cp-a0/registry.json';
const HISTORICAL_REGISTRY_SHA256 = '05f29d947ec65398fee37851a583afc781adc87d6b7d382b1da45eb46f80dc4f';
const RUNTIME_REGISTRY = 'contracts/agent-driven-a.registry.json';
const RUNTIME_SCHEMA = 'contracts/agent-driven-a.schema.json';

// NL-012: the research brief carries the whole local library (128 shots plus three staged
// narration assets), so its local_asset_ids bound moves from 64 to 131. The short film brief
// keeps 64. This is the ONE reviewed difference in the shared schema; the freeze below stays
// complete for every other definition and for every other keyword of ResearchBrief.
const RESEARCH_BRIEF_LOCAL_ASSET_IDS_MAX_ITEMS = 131;
const RESEARCH_BRIEF_LOCAL_ASSET_IDS_FROZEN_MAX_ITEMS = 64;
/** Put the runtime ResearchBrief back to its frozen bound so the general freeze compares
 * the schema without this one reviewed difference. */
function withFrozenResearchBriefBound(schema: SchemaFile): SchemaFile {
  const copy = structuredClone(schema) as unknown as {
    $defs: Record<string, { properties?: Record<string, { maxItems?: number }> }>;
  };
  const brief = copy.$defs['ResearchBrief'];
  const local = brief?.properties?.['local_asset_ids'];
  expect(local?.maxItems, 'NL-012 reviewed capacity before historical comparison').toBe(RESEARCH_BRIEF_LOCAL_ASSET_IDS_MAX_ITEMS);
  local!.maxItems = RESEARCH_BRIEF_LOCAL_ASSET_IDS_FROZEN_MAX_ITEMS;
  return copy as unknown as SchemaFile;
}

/**
 * The durable post-B2 expected schema (MAIN adjudication D-f).
 *
 * The expectation is a frozen file with its own digest and it is never derived from
 * the schema under test: the runtime schema can never act as its own expectation.
 */
const POST_B2_FIXTURE = 'fixtures/nl013-b2/agent-driven-a-post-b2.schema.json';
const POST_B2_FIXTURE_SHA256 = '2861165489877c3729ef790d02f11479e42bd4da4bcfa0e0bfc615a8a431236e';

/** The frozen CP-A0 route count. The four NL-013 routes are appended to it. */
const HISTORICAL_ROUTE_COUNT = 31;

/** The four reviewed NL-013 D-05/D-06 chapter feedback routes, in registry order. */
const NL013_ROUTE_IDS = ['chapter.index.read', 'feedback.read', 'feedback.create', 'feedback.resolve'] as const;

/** The exact route objects the appendix adds. Anything else is a drift. */
const NL013_ROUTES = [
  {
    id: 'chapter.index.read',
    method: 'GET',
    path: '/api/agent/v1/projects/:id/runs/:run/chapter-index',
    tool: 'narralens_chapter_index_read',
    input: 'ChapterIndexReadInput',
    output: 'ChapterIndexRead',
    scope: 'read',
    owner: 'main',
    businessProducer: 'MAIN',
    protocolOwner: 'BRIDGE',
    registrationOwner: 'MAIN',
    production: 'NOT_IMPLEMENTED',
    authChannel: 'authenticated',
    gatePolicy: 'none',
  },
  {
    id: 'feedback.read',
    method: 'GET',
    path: '/api/agent/v1/projects/:id/feedback',
    tool: 'narralens_feedback_read',
    input: 'FeedbackReadInput',
    output: 'FeedbackRead',
    scope: 'read',
    owner: 'main',
    businessProducer: 'MAIN',
    protocolOwner: 'BRIDGE',
    registrationOwner: 'MAIN',
    production: 'NOT_IMPLEMENTED',
    authChannel: 'authenticated',
    gatePolicy: 'none',
  },
  {
    id: 'feedback.create',
    method: 'POST',
    path: '/api/agent/v1/projects/:id/feedback',
    tool: null,
    input: 'FeedbackCreateInput',
    output: 'FeedbackCreateOutput',
    scope: 'trusted_ui',
    owner: 'main',
    businessProducer: 'MAIN',
    protocolOwner: 'BRIDGE',
    registrationOwner: 'MAIN',
    production: 'NOT_IMPLEMENTED',
    authChannel: 'trusted_ui',
    gatePolicy: 'none',
  },
  {
    id: 'feedback.resolve',
    method: 'POST',
    path: '/api/agent/v1/projects/:id/feedback/:feedback/resolve',
    tool: null,
    input: 'FeedbackResolveInput',
    output: 'FeedbackResolveOutput',
    scope: 'trusted_ui',
    owner: 'main',
    businessProducer: 'MAIN',
    protocolOwner: 'BRIDGE',
    registrationOwner: 'MAIN',
    production: 'NOT_IMPLEMENTED',
    authChannel: 'trusted_ui',
    gatePolicy: 'none',
  },
];

/**
 * The definitions the shared schema gained after the approved candidate copy.
 *
 * The NL-013 chapter feedback DTOs are this ticket's own reviewed contract. The
 * two cover definitions belong to the NL-010 cover lane; they are listed so that
 * the difference between the approved candidate and the runtime schema is
 * enumerated and never silent, not because this ticket reviewed them.
 */
const ADDED_SCHEMA_DEFINITIONS = [
  'AnchorResolutionWire',
  'AnchorSegmentWire',
  'AnchorStaleReason',
  'ChapterEntry',
  'ChapterIndex',
  'ChapterIndexRead',
  'ChapterIndexReadInput',
  'ChapterIndexRefusalReason',
  'ChapterParagraphEntry',
  'ChapterShotEntry',
  'CoverBinding',
  'ExplainerRankedRecipe',
  'FeedbackAnchorTarget',
  'FeedbackCreateInput',
  'FeedbackCreateOutput',
  'FeedbackCurrentProjection',
  'FeedbackFact',
  'FeedbackItem',
  'FeedbackRead',
  'FeedbackReadInput',
  'FeedbackReadItem',
  'FeedbackResolution',
  'FeedbackResolveInput',
  'FeedbackResolveOutput',
  'ResearchChapterPartition',
];

/**
 * The reviewed additive contract spellings the shared schema may carry on top of the
 * frozen candidate's `Instance.contract_version` enum.
 *
 * MAIN (NL013_B2_R2_MAIN_CONFLICT_RULING_R1.md, C-1) keeps the freeze guard an explicit,
 * item-by-item list: the enum may only grow by a spelling that is named here. There is no
 * prefix match, no implicit extension and no other version - `cp-a0-r4+research-partition-v1`
 * is the single new spelling this ticket admits.
 */
const REVIEWED_ADDITIVE_CONTRACT_VERSIONS = ['cp-a0-r4+chapter-feedback-v1', 'cp-a0-r4+research-partition-v1'] as const;

/** The one property NL-013 B2 adds to `$defs/ResearchInputs`, and the definition it names. */
const RESEARCH_PARTITION_PROPERTY = 'chapter_partition';
const RESEARCH_PARTITION_DEFINITION = 'ResearchChapterPartition';
/** The format identifier of the partition, as the B2 contract defines it. */
const RESEARCH_PARTITION_FORMAT = 'narralens.chapter-partition@1';
/** The paragraph id pattern the frozen contract already uses for `first_chapter_paragraph_ids`. */
const PARAGRAPH_ID_PATTERN = '^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$';

/**
 * The definitions of the approved candidate copy that the runtime schema changed.
 *
 * Every other historical definition has to stay byte-identical, so a silent
 * change anywhere else in the contract fails this test.
 */
const CHANGED_SCHEMA_DEFINITIONS = ['Instance', 'TaskPrepare', 'ExplainerLayer', 'ExplainerReveal', 'ExplainerSvgGroup', 'ResearchInputs'];

interface SchemaNode {
  readonly type?: unknown;
  readonly additionalProperties?: unknown;
  readonly properties?: Record<string, SchemaNode>;
  readonly required?: readonly string[];
  readonly enum?: readonly unknown[];
  readonly items?: SchemaNode;
  readonly oneOf?: readonly SchemaNode[];
  readonly allOf?: readonly SchemaNode[];
  readonly [keyword: string]: unknown;
}
interface SchemaFile {
  readonly $defs: Record<string, SchemaNode>;
  readonly [keyword: string]: unknown;
}

const vectors = JSON.parse(readFileSync('docs/agent-driven-v1/cp-a0/contract-vectors.json', 'utf8')) as {
  vectors: { id: string; schema: string; valid: boolean; value: unknown }[];
};
const sha256 = (bytes: Buffer | string): string => createHash('sha256').update(bytes).digest('hex');

describe('approved A runtime contracts', () => {

  it('adds only the NL-004 scene definitions and optional storyboard property to the previous contract',()=>{
    expect(sha256(readFileSync(BEFORE_NL004_SCHEMA))).toBe('462f7212d3d66cd48c98a8f348be3c18623250bd1610835aa1d392fb3ef9c3f5');
    const before=JSON.parse(readFileSync(BEFORE_NL004_SCHEMA,'utf8'));
    const after=JSON.parse(readFileSync(SCENE_SCHEMA,'utf8'));
    const changed=Object.keys(after.$defs).filter(k=>JSON.stringify(after.$defs[k])!==JSON.stringify(before.$defs[k])).sort();
    expect(changed).toEqual(['ExplainerClaim','ExplainerLayer','ExplainerLine','ExplainerRect','ExplainerReveal','ExplainerScene','ExplainerSource','ExplainerText','Storyboard']);
    for(const k of Object.keys(before.$defs))if(k!=='Storyboard')expect(after.$defs[k],k).toEqual(before.$defs[k]);
    const {explainer_scenes,...rest}=after.$defs.Storyboard.properties;
    expect(rest).toEqual(before.$defs.Storyboard.properties);
    expect(after.$defs.Storyboard.required).toEqual(before.$defs.Storyboard.required);
    expect(explainer_scenes).toEqual({type:'array',items:{$ref:'#/$defs/ExplainerScene'},minItems:1,maxItems:32});
  });

  it('extends the scene contract only with a closed SVG source and optional inner reveal target',()=>{
    const before=JSON.parse(readFileSync(SCENE_SCHEMA,'utf8'));
    const after=JSON.parse(readFileSync(VECTOR_SCHEMA,'utf8'));
    const changed=Object.keys(after.$defs).filter(k=>JSON.stringify(after.$defs[k])!==JSON.stringify(before.$defs[k])).sort();
    expect(changed).toEqual(['ExplainerLayer','ExplainerReveal','ExplainerSvgGroup']);
    const layer=structuredClone(after.$defs.ExplainerLayer);layer.properties.primitives.items.oneOf.pop();
    expect(layer).toEqual(before.$defs.ExplainerLayer);
    const reveal=structuredClone(after.$defs.ExplainerReveal);delete reveal.properties.group_id;
    expect(reveal).toEqual(before.$defs.ExplainerReveal);
    expect(after.$defs.ExplainerLayer.additionalProperties).toBe(false);
    expect(after.$defs.ExplainerReveal.properties.group_id).toEqual({type:'string',pattern:'^[a-zA-Z0-9_.:-]{1,128}$'});
  });

  it('adds only the optional closed audio/cue binding to the vector scene contract',()=>{
    const before=JSON.parse(readFileSync(VECTOR_SCHEMA,'utf8')),after=JSON.parse(readFileSync(TIMING_SCHEMA,'utf8'));
    expect(Object.keys(after.$defs).filter(k=>JSON.stringify(after.$defs[k])!==JSON.stringify(before.$defs[k]))).toEqual(['ExplainerScene']);
    const scene=structuredClone(after.$defs.ExplainerScene);delete scene.properties.timing_binding;expect(scene).toEqual(before.$defs.ExplainerScene);
    expect(after.$defs.ExplainerScene.properties.timing_binding.additionalProperties).toBe(false);
    expect(after.$defs.ExplainerScene.properties.timing_binding.required).toEqual(['narration_sha256','shot_start_frame','subtitle_cues_sha256']);
  });

  it('adds only the bounded unit reveal action to the audio-bound scene contract',()=>{
    const before=JSON.parse(readFileSync(TIMING_SCHEMA,'utf8')),after=JSON.parse(readFileSync(CURRENT_SCHEMA,'utf8'));
    expect(Object.keys(after.$defs).filter(k=>JSON.stringify(after.$defs[k])!==JSON.stringify(before.$defs[k]))).toEqual(['ExplainerReveal']);
    const reveal=structuredClone(after.$defs.ExplainerReveal);expect(reveal.properties.action.enum.pop()).toBe('unit_reveal');expect(reveal).toEqual(before.$defs.ExplainerReveal);
  });

  it('executes every frozen positive and negative wire vector through the production validator', () => {
    expect(vectors.vectors).toHaveLength(1335);
    for (const v of vectors.vectors) {
      let valid = true;
      try { validateAgentDefinition(v.schema, v.value); } catch { valid = false; }
      expect(valid, v.id).toBe(v.valid);
    }
  });
  it('has the complete route set and rejects values for no-input routes', () => {
    // The frozen 31 plus the four reviewed NL-013 routes. The appendix is appended,
    // so the historical count is still the count of the historical routes.
    expect(agentRoutes).toHaveLength(HISTORICAL_ROUTE_COUNT + NL013_ROUTE_IDS.length);
    expect(validateAgentRouteInput('instance', undefined)).toBeUndefined();
    expect(() => validateAgentRouteInput('instance', {})).toThrow();
    expect(() => validateAgentDefinition('not-a-definition', {})).toThrow();
  });
  it('keeps the runtime wire schema the approved candidate plus exactly the enumerated additions', () => {
    // The approved candidate copy is never rewritten: it is pinned by its own digest.
    expect(sha256(readFileSync(APPROVED_SCHEMA_CANDIDATE))).toBe(APPROVED_SCHEMA_CANDIDATE_SHA256);
    const before = JSON.parse(readFileSync(APPROVED_SCHEMA_CANDIDATE, 'utf8')) as SchemaFile;
    const after = withFrozenResearchBriefBound(JSON.parse(readFileSync(RUNTIME_SCHEMA, 'utf8')) as SchemaFile);
    // The durable expectation is a frozen file with its own digest (D-f), never the schema under test.
    readPostB2Fixture();
    const beforeNames = Object.keys(before.$defs);
    const afterNames = Object.keys(after.$defs);
    // No historical definition was removed.
    for (const name of beforeNames) expect(afterNames, name).toContain(name);
    // The definitions that were added are exactly the enumerated ones.
    expect(
      afterNames.filter((name) => !beforeNames.includes(name)).sort(),
      'the added definition names',
    ).toEqual([...ADDED_SCHEMA_DEFINITIONS].sort());
    // The definitions that changed are exactly the enumerated ones (D-e: key order never decides).
    const changed = beforeNames.filter((name) => !canonicalEquals(after.$defs[name], before.$defs[name])).sort();
    expect(changed, 'the changed definition names').toEqual([...CHANGED_SCHEMA_DEFINITIONS].sort());
    // Every historical definition that is not one of the enumerated changes is the frozen baseline.
    for (const name of beforeNames) {
      if (CHANGED_SCHEMA_DEFINITIONS.includes(name)) continue;
      expectCanonical(after.$defs[name], before.$defs[name], `the ${name} definition`);
    }
    // Every added definition carries the frozen post-B2 content, not only its name (D-b).
    // The content itself is compared in the change test below, after the node assertions,
    // so that a drift is always reported at the node that drifted.
    // The root of the schema (its $id, its description, its own properties) is unchanged.
    const { $defs: _beforeDefs, ...beforeRoot } = before;
    const { $defs: _afterDefs, ...afterRoot } = after;
    expectCanonical(afterRoot, beforeRoot, 'the schema root');
  });
  it('carries exactly the enumerated change in every definition the shared schema changed', () => {
    const before = JSON.parse(readFileSync(APPROVED_SCHEMA_CANDIDATE, 'utf8')) as SchemaFile;
    const after = withFrozenResearchBriefBound(JSON.parse(readFileSync(RUNTIME_SCHEMA, 'utf8')) as SchemaFile);
    // The durable expectation is a frozen file with its own digest (D-f).
    const expected = readPostB2Fixture();
    const changed = beforeNames(before).filter((name) => !canonicalEquals(after.$defs[name], before.$defs[name])).sort();
    expect(changed, 'the changed definition names').toEqual([...CHANGED_SCHEMA_DEFINITIONS].sort());

    // Instance (N9): the reviewed additive contract spellings, and nothing else. MAIN C-1 keeps
    // this guard an explicit, item-by-item list of the versions the enum may grow by.
    expectContractVersionEnum(
      after.$defs['Instance']!.properties!['contract_version']!.enum!,
      before.$defs['Instance']!.properties!['contract_version']!.enum!,
    );
    // The contract version is still a bare enumeration: no other keyword rides along with it.
    expect(Object.keys(after.$defs['Instance']!.properties!['contract_version']!).sort(), 'the contract version keywords').toEqual(['enum']);

    // Instance (N10): apart from those spellings the whole definition is the frozen baseline.
    expectCanonical(after.$defs['Instance'], expectedInstance(before.$defs['Instance']!), 'the Instance definition');

    // TaskPrepare (N11): the optional frozen cover fact of the task.
    const taskBefore = before.$defs['TaskPrepare']!;
    const taskAfter = after.$defs['TaskPrepare']!;
    expect(taskAfter.properties!['cover_binding'], 'the TaskPrepare cover_binding property').toEqual({
      $ref: '#/$defs/CoverBinding',
      description: 'Optional. The frozen cover fact of this task, in its own strict version. Only the Host derives it from an accepted, trusted cover decision; the runtime consumes it and never reads the latest candidates.',
    });
    // Apart from that property the whole definition is the frozen baseline.
    expectCanonical(taskAfter, expectedTaskPrepare(taskBefore), 'the TaskPrepare definition');

    // ExplainerLayer (N12): one more closed primitive, the ranked recipe.
    const layerBefore = before.$defs['ExplainerLayer']!;
    const layerAfter = after.$defs['ExplainerLayer']!;
    expect(layerAfter.properties!['primitives'], 'the ExplainerLayer primitives property').toEqual({
      type: 'array',
      items: { oneOf: [...layerBefore.properties!['primitives']!.items!.oneOf!, { $ref: '#/$defs/ExplainerRankedRecipe' }] },
      minItems: 1,
      maxItems: 256,
    });
    // Apart from that primitive the whole definition is the frozen baseline.
    expectCanonical(layerAfter, expectedExplainerLayer(layerBefore), 'the ExplainerLayer definition');

    // ExplainerReveal (N13): the translate action, its closed translation, and the conditional.
    const revealBefore = before.$defs['ExplainerReveal']!;
    const revealAfter = after.$defs['ExplainerReveal']!;
    expect(revealAfter.properties!['action'], 'the ExplainerReveal action property').toEqual({ enum: [...revealBefore.properties!['action']!.enum!, 'translate'] });
    expect(revealAfter.properties!['translation'], 'the ExplainerReveal translation property').toEqual({
      type: 'object',
      additionalProperties: false,
      properties: {
        dx: { type: 'integer', minimum: -192000, maximum: 192000 },
        dy: { type: 'integer', minimum: -108000, maximum: 108000 },
      },
      required: ['dx', 'dy'],
    });
    expect(revealAfter.allOf, 'the ExplainerReveal conditional').toEqual([
      {
        if: { properties: { action: { const: 'translate' } }, required: ['action'] },
        then: { required: ['translation', 'group_id'], properties: { translation: {}, group_id: {} } },
        else: { not: { required: ['translation'], properties: { translation: {} } } },
      },
    ]);
    // Apart from those the whole definition is the frozen baseline.
    expectCanonical(revealAfter, expectedExplainerReveal(revealBefore), 'the ExplainerReveal definition');

    // ExplainerSvgGroup (N14): three more closed backends.
    const svgBefore = before.$defs['ExplainerSvgGroup']!;
    const svgAfter = after.$defs['ExplainerSvgGroup']!;
    expect(svgAfter.properties!['backend'], 'the ExplainerSvgGroup backend property').toEqual({ enum: [...svgBefore.properties!['backend']!.enum!, 'ztd_charts', 'lucide', 'narralens_authored'] });
    // Apart from those backends the whole definition is the frozen baseline.
    expectCanonical(svgAfter, expectedExplainerSvgGroup(svgBefore), 'the ExplainerSvgGroup definition');

    // ResearchInputs (N1-N8): the only permitted delta is the reviewed chapter_partition property
    // (MAIN C-2). Everything else about it stays field-for-field the frozen baseline.
    expectResearchInputsDelta(
      before.$defs['ResearchInputs']!,
      after.$defs['ResearchInputs']!,
      after.$defs['ResearchChapterPartition'],
    );

    // Every added definition carries the frozen post-B2 content, not only its name (D-b).
    for (const name of ADDED_SCHEMA_DEFINITIONS) {
      expectCanonical(after.$defs[name], expected.$defs[name], `the ${name} definition`);
    }

    // D-g: the whole schema against the durable frozen expectation. The node assertions above
    // come first, so a drift is reported at the node that drifted, not only here.
    expectCanonical(after, expected, 'the whole runtime schema against the durable post-B2 fixture');
  });
  it('keeps the historical CP-A0 contract copy exactly as it was approved', () => {
    // The snapshot is pinned by its own digest, so the copy and the assertion cannot
    // drift together unnoticed.
    expect(sha256(readFileSync(CP_A0_SCHEMA))).toBe(CP_A0_SCHEMA_SHA256);
    // The historical registry copy is pinned the same way: it is never rewritten, and
    // it is NOT the runtime registry any more - the runtime one carries the four
    // additive NL-013 routes, which are frozen separately below.
    expect(sha256(readFileSync(HISTORICAL_REGISTRY))).toBe(HISTORICAL_REGISTRY_SHA256);
  });
  it('changed only the storyboard and added the independent subtitle cue', () => {
    // The snapshot is pinned by its own digest, so the before and the after cannot
    // drift together unnoticed.
    expect(sha256(readFileSync(BEFORE_SCHEMA))).toBe('b7722068591c7365518a6e23506df89d3950c906ddd8397d92f5d0775e374c74');
    const before = JSON.parse(readFileSync(BEFORE_SCHEMA, 'utf8')) as { $defs: Record<string, unknown> };
    const after = JSON.parse(readFileSync(CREATIVE_CUES_SCHEMA, 'utf8')) as { $defs: Record<string, unknown> };
    const changed = Object.keys(after.$defs).filter(name => JSON.stringify(after.$defs[name]) !== JSON.stringify(before.$defs[name]));
    expect(changed.sort()).toEqual(['Storyboard', 'SubtitleCue']);
    expect(Object.keys(before.$defs)).not.toContain('SubtitleCue');
    // Every other definition is byte for byte the same.
    for (const name of Object.keys(before.$defs)) {
      if (name === 'Storyboard') continue;
      expect(JSON.stringify(after.$defs[name]), name).toBe(JSON.stringify(before.$defs[name]));
    }
    // The storyboard gained exactly one optional property and nothing else.
    const beforeBoard = before.$defs['Storyboard'] as { properties: Record<string, unknown>; required: string[] };
    const afterBoard = after.$defs['Storyboard'] as { properties: Record<string, unknown>; required: string[] };
    expect(Object.keys(afterBoard.properties)).toEqual([...Object.keys(beforeBoard.properties), 'subtitle_cues']);
    expect(afterBoard.required).toEqual(beforeBoard.required);
    for (const name of Object.keys(beforeBoard.properties)) expect(afterBoard.properties[name], name).toEqual(beforeBoard.properties[name]);
    expect(afterBoard.properties['subtitle_cues']).toEqual({
      type: 'array', items: { $ref: '#/$defs/SubtitleCue' }, maxItems: 512, minItems: 1,
    });
  });
  it('changes the research brief local_asset_ids bound only, and only to the reviewed number', () => {
    const before = JSON.parse(readFileSync(APPROVED_SCHEMA_CANDIDATE, 'utf8')) as SchemaFile;
    const after = JSON.parse(readFileSync(RUNTIME_SCHEMA, 'utf8')) as SchemaFile;
    // The one reviewed difference, stated exactly.
    expect(
      after.$defs['ResearchBrief']!.properties!['local_asset_ids']!['maxItems'],
      'the research brief local_asset_ids bound',
    ).toBe(RESEARCH_BRIEF_LOCAL_ASSET_IDS_MAX_ITEMS);
    expect(
      before.$defs['ResearchBrief']!.properties!['local_asset_ids']!['maxItems'],
      'the frozen research brief local_asset_ids bound',
    ).toBe(RESEARCH_BRIEF_LOCAL_ASSET_IDS_FROZEN_MAX_ITEMS);
    // Every other keyword of the research brief is the frozen baseline.
    expectCanonical(
      withFrozenResearchBriefBound(after).$defs['ResearchBrief'],
      before.$defs['ResearchBrief'],
      'the research brief definition outside the local_asset_ids bound',
    );
    // The short film brief is untouched: its bound and its whole definition are frozen.
    expect(
      after.$defs['ShortFilmBrief']!.properties!['local_asset_ids']!['maxItems'],
      'the short film brief local_asset_ids bound',
    ).toBe(RESEARCH_BRIEF_LOCAL_ASSET_IDS_FROZEN_MAX_ITEMS);
    expectCanonical(after.$defs['ShortFilmBrief'], before.$defs['ShortFilmBrief'], 'the short film brief definition');
  });
  it('keeps the historical creative-cues definition strict (later research bounds are separately preserved)', () => {
    const after = JSON.parse(readFileSync(CREATIVE_CUES_SCHEMA, 'utf8')) as { $defs: Record<string, { properties: Record<string, unknown>; required: string[]; additionalProperties: boolean }> };
    const cue = after.$defs['SubtitleCue']!;
    expect(Object.keys(cue.properties).sort()).toEqual(['cue_id', 'end_frame', 'paragraph_id', 'start_frame', 'text']);
    expect(cue.required.sort()).toEqual(['cue_id', 'end_frame', 'paragraph_id', 'start_frame', 'text']);
    expect(cue.additionalProperties).toBe(false);
    // A cue is a planned interval of the whole film at 30fps.
    expect(cue.properties['start_frame']).toEqual({ type: 'integer', minimum: 0 });
    expect(cue.properties['end_frame']).toEqual({ type: 'integer', minimum: 1, maximum: 18000 });
    expect(cue.properties['text']).toEqual({ type: 'string', minLength: 1, maxLength: 2000 });
    for (const name of ['cue_id', 'paragraph_id']) {
      expect(cue.properties[name]).toEqual({ type: 'string', pattern: '^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$' });
    }
    // The empty cue list is not a way to switch the subtitles off.
    expect(() => validateAgentDefinition('SubtitleCue', { cue_id: 'c1', paragraph_id: 'p1', start_frame: 0, end_frame: 30, text: 'a' })).not.toThrow();
    expect(() => validateAgentDefinition('Storyboard', { kind: 'storyboard', fps: 30, shots: [{ shot_id: 's1', paragraph_id: 'p1', asset_id: null, duration_frames: 30, caption: '', concept_text: '' }], subtitle_cues: [] })).toThrow();
    expect(() => validateAgentDefinition('Storyboard', { kind: 'storyboard', fps: 30, shots: [{ shot_id: 's1', paragraph_id: 'p1', asset_id: null, duration_frames: 30, caption: '', concept_text: '' }], subtitle_cues: null })).toThrow();
  });
});

describe('the NL-013 route registry appendix', () => {
  const historical = JSON.parse(readFileSync(HISTORICAL_REGISTRY, 'utf8')) as { routes: unknown[] };

  it('keeps the 31 historical routes byte-identical and in order', () => {
    expect(historical.routes).toHaveLength(HISTORICAL_ROUTE_COUNT);
    // The historical routes are the byte-identical PREFIX of the runtime registry:
    // nothing moved, nothing was renamed, nothing was reordered.
    expect(JSON.stringify(agentRoutes.slice(0, HISTORICAL_ROUTE_COUNT))).toBe(JSON.stringify(historical.routes));
  });

  it('appends exactly the four reviewed NL-013 routes', () => {
    expect(JSON.stringify(agentRoutes.slice(HISTORICAL_ROUTE_COUNT))).toBe(JSON.stringify(NL013_ROUTES));
    expect(AGENT_ROUTE_IDS.slice(HISTORICAL_ROUTE_COUNT)).toEqual([...NL013_ROUTE_IDS]);
  });

  it('keeps every route id and every tool name unique', () => {
    const ids = agentRoutes.map((route) => route.id);
    expect(new Set(ids).size).toBe(ids.length);
    const tools = agentRoutes.map((route) => route.tool).filter((tool): tool is string => tool !== null);
    expect(new Set(tools).size).toBe(tools.length);
    // None of the four collides with a historical id or tool.
    const historicalIds = new Set((historical.routes as { id: string }[]).map((route) => route.id));
    for (const id of NL013_ROUTE_IDS) expect(historicalIds.has(id), id).toBe(false);
  });

  it('keeps the runtime registry file byte-identical to the historical copy outside the four added routes', () => {
    const historicalText = readFileSync(HISTORICAL_REGISTRY, 'utf8');
    const currentText = readFileSync(RUNTIME_REGISTRY, 'utf8');
    const routesStart = historicalText.indexOf('"routes": [');
    expect(routesStart).toBeGreaterThan(-1);
    expect(currentText.indexOf('"routes": [')).toBe(routesStart);
    // Everything before the routes array is byte-identical.
    expect(currentText.slice(0, routesStart)).toBe(historicalText.slice(0, routesStart));
    const historicalRoutes = historicalText.slice(routesStart, historicalText.indexOf('\n  ],', routesStart));
    const currentRoutes = currentText.slice(routesStart, currentText.indexOf('\n  ],', routesStart));
    // The 31 historical route objects are byte-identical, up to the last one.
    const inserted = currentRoutes.indexOf('\n    },\n    {\n      "id": "chapter.index.read"');
    expect(inserted).toBeGreaterThan(-1);
    expect(currentRoutes.slice(0, inserted)).toBe(historicalRoutes.slice(0, historicalRoutes.length - '\n    }'.length));
    // Everything after the routes array is byte-identical.
    expect(currentText.slice(currentText.indexOf('\n  ],', routesStart))).toBe(historicalText.slice(historicalText.indexOf('\n  ],', routesStart)));
  });

  it('registers the four routes and keeps their production status equal to what the handlers deliver', () => {
    // The MCP façade exposes exactly the two read tools of the four. The two writes
    // are trusted-UI only: an agent can read an opinion, never leave or close one.
    const exposed = exposedToolNames();
    expect(exposed).toContain('narralens_chapter_index_read');
    expect(exposed).toContain('narralens_feedback_read');
    expect(routeByToolName('narralens_feedback_create')).toBeNull();
    expect(routeByToolName('narralens_feedback_resolve')).toBeNull();
    // Every registry route, the four included, is registered on the MCP host client.
    const ports = createHostApplicationPorts({ baseUrl: 'http://127.0.0.1:4173' }) as unknown as Record<string, unknown>;
    for (const id of NL013_ROUTE_IDS) expect(typeof ports[id], id).toBe('function');
    // The Host dispatcher registers a handler for each of the four route ids.
    const host = readFileSync('src/host/agent-driven/creation-application.ts', 'utf8');
    for (const id of NL013_ROUTE_IDS) {
      expect(host, id).toMatch(new RegExp(`['"]${id.replace('.', '\\.')}['"]\\s*:`));
    }
    // The registry is still the unfrozen candidate and no route claims to be released:
    // the four carry the same production marker as the 31 historical ones, so the
    // registry does not claim more than the handlers have delivered.
    const registry = JSON.parse(readFileSync(RUNTIME_REGISTRY, 'utf8')) as { state: string; routes: { id: string; production: string }[] };
    expect(registry.state).toBe('REVIEW_CANDIDATE_NOT_FROZEN_NOT_RELEASED');
    for (const route of registry.routes) expect(route.production, route.id).toBe('NOT_IMPLEMENTED');
  });
});

/** The definition names of a schema file. */
function beforeNames(schema: SchemaFile): string[] {
  return Object.keys(schema.$defs);
}

/**
 * The contract versions the shared schema must carry: the frozen candidate's enum plus the
 * reviewed additive spellings, named one by one.
 *
 * Any version that is not on that list fails, so an unreviewed spelling, a prefix match or
 * an implicit extension is a drift. The frozen versions keep their frozen order; only the
 * reviewed additions are new.
 */
function expectContractVersionEnum(actual: readonly unknown[], baseline: readonly unknown[]): void {
  const allowed = [...baseline, ...REVIEWED_ADDITIVE_CONTRACT_VERSIONS];
  // Exactly as many versions as the reviewed set: nothing added, nothing dropped.
  expect(actual).toHaveLength(allowed.length);
  // Every version appears once: a duplicate is a spelling twice over.
  expect(new Set(actual).size).toBe(actual.length);
  // Every reviewed spelling is present, and every present spelling is reviewed.
  for (const version of allowed) expect(actual, String(version)).toContain(version);
  for (const version of actual) expect(allowed, String(version)).toContain(version);
  // The frozen versions keep their frozen order.
  expect(actual.filter((version) => baseline.includes(version))).toEqual([...baseline]);
}

/**
 * The canonical form of a schema value (MAIN adjudication D-d and D-e).
 *
 * Object keys are sorted, so the order in which a schema was written never decides a
 * verdict; arrays keep their order, because there an order is part of the contract;
 * `required` is the one exception - it is a set of names, so it is compared as a set.
 */
function canonicalSchema(value: unknown): unknown {
  if (Array.isArray(value)) return value.map((entry) => canonicalSchema(entry));
  if (value !== null && typeof value === 'object') {
    const source = value as Record<string, unknown>;
    const canonical: Record<string, unknown> = {};
    for (const key of Object.keys(source).sort()) {
      const entry = source[key];
      canonical[key] =
        key === 'required' && Array.isArray(entry)
          ? [...entry].map((name) => canonicalSchema(name)).sort()
          : canonicalSchema(entry);
    }
    return canonical;
  }
  return value;
}

/** Two schema values are equal when their canonical forms are equal. */
function canonicalEquals(actual: unknown, expected: unknown): boolean {
  return JSON.stringify(canonicalSchema(actual)) === JSON.stringify(canonicalSchema(expected));
}

/**
 * Two schema values are equal when their canonical forms are equal.
 *
 * The label names the node, so a failure points at the node that drifted instead of at
 * the comparison that noticed it.
 */
function expectCanonical(actual: unknown, expected: unknown, what: string): void {
  expect(canonicalSchema(actual), `${what} (canonical)`).toEqual(canonicalSchema(expected));
}

/**
 * The durable post-B2 expected schema, pinned by its own digest (MAIN adjudication D-f).
 *
 * The expectation is a frozen file: it is never derived from the schema under test, so
 * the runtime schema can never act as its own expectation.
 */
function readPostB2Fixture(): SchemaFile {
  expect(sha256(readFileSync(POST_B2_FIXTURE)), 'the durable post-B2 fixture digest').toBe(POST_B2_FIXTURE_SHA256);
  return JSON.parse(readFileSync(POST_B2_FIXTURE, 'utf8')) as SchemaFile;
}

/** A mutable view of a schema node, used to build an expectation from the frozen baseline. */
type DraftNode = Record<string, unknown>;

function draftOf(node: SchemaNode): DraftNode {
  return structuredClone(node) as DraftNode;
}

/**
 * The expected `Instance`: the frozen baseline plus the reviewed contract-version
 * spellings. Everything else about the definition stays the baseline.
 */
function expectedInstance(baseline: SchemaNode): DraftNode {
  const expected = draftOf(baseline);
  const properties = expected['properties'] as Record<string, DraftNode>;
  const contractVersion = properties['contract_version']!;
  contractVersion['enum'] = [...(contractVersion['enum'] as unknown[]), ...REVIEWED_ADDITIVE_CONTRACT_VERSIONS];
  return expected;
}

/** The expected `TaskPrepare`: the frozen baseline plus the optional frozen cover fact. */
function expectedTaskPrepare(baseline: SchemaNode): DraftNode {
  const expected = draftOf(baseline);
  const properties = expected['properties'] as Record<string, DraftNode>;
  properties['cover_binding'] = {
    $ref: '#/$defs/CoverBinding',
    description: 'Optional. The frozen cover fact of this task, in its own strict version. Only the Host derives it from an accepted, trusted cover decision; the runtime consumes it and never reads the latest candidates.',
  };
  return expected;
}

/** The expected `ExplainerLayer`: the frozen baseline plus the ranked recipe primitive. */
function expectedExplainerLayer(baseline: SchemaNode): DraftNode {
  const expected = draftOf(baseline);
  const properties = expected['properties'] as Record<string, DraftNode>;
  const items = properties['primitives']!['items'] as DraftNode;
  items['oneOf'] = [...(items['oneOf'] as DraftNode[]), { $ref: '#/$defs/ExplainerRankedRecipe' }];
  return expected;
}

/** The expected `ExplainerReveal`: the frozen baseline plus the translate action and its closed translation. */
function expectedExplainerReveal(baseline: SchemaNode): DraftNode {
  const expected = draftOf(baseline);
  const properties = expected['properties'] as Record<string, DraftNode>;
  const action = properties['action']!;
  action['enum'] = [...(action['enum'] as unknown[]), 'translate'];
  properties['translation'] = {
    type: 'object',
    additionalProperties: false,
    properties: {
      dx: { type: 'integer', minimum: -192000, maximum: 192000 },
      dy: { type: 'integer', minimum: -108000, maximum: 108000 },
    },
    required: ['dx', 'dy'],
  };
  expected['allOf'] = [
    {
      if: { properties: { action: { const: 'translate' } }, required: ['action'] },
      then: { required: ['translation', 'group_id'], properties: { translation: {}, group_id: {} } },
      else: { not: { required: ['translation'], properties: { translation: {} } } },
    },
  ];
  return expected;
}

/** The expected `ExplainerSvgGroup`: the frozen baseline plus the three reviewed backends. */
function expectedExplainerSvgGroup(baseline: SchemaNode): DraftNode {
  const expected = draftOf(baseline);
  const properties = expected['properties'] as Record<string, DraftNode>;
  const backend = properties['backend']!;
  backend['enum'] = [...(backend['enum'] as unknown[]), 'ztd_charts', 'lucide', 'narralens_authored'];
  return expected;
}

/**
 * The chapter partition schema of the B2 contract definition: a closed object of exactly a
 * format identifier and a non-empty list of unique, closed chapters of paragraph ids.
 */
/**
 * The exact keywords a schema node may carry.
 *
 * An unapproved keyword - an extra `maxItems`, for instance - changes the set of
 * inputs the schema accepts, so it is a drift and not a cosmetic detail: the frozen
 * contract's definition and this guard have to agree keyword for keyword.
 */
function expectExactKeywords(node: SchemaNode, expected: readonly string[], what: string): void {
  expect(Object.keys(node).sort(), `${what} keywords`).toEqual([...expected].sort());
}

function expectChapterPartitionSchema(node: SchemaNode): void {
  // The partition root carries exactly these four keywords and nothing else.
  expectExactKeywords(node, ['type', 'additionalProperties', 'properties', 'required'], 'the chapter partition root');
  // The object type is REQUIRED, not optional: an omitted `type` would let a partition
  // that is not an object at all pass this guard.
  expect(node.type, 'the chapter partition root type').toBe('object');
  expect(node.additionalProperties, 'the chapter partition root additionalProperties').toBe(false);
  expect(Object.keys(node.properties ?? {}).sort(), 'the chapter partition root property names').toEqual(['chapters', 'format']);
  expect([...(node.required ?? [])].sort(), 'the chapter partition root required names').toEqual(['chapters', 'format']);
  // The format is the constant alone: no other keyword may ride along with it.
  const format = node.properties?.['format'];
  expect(format, 'the partition format').toBeDefined();
  expectExactKeywords(format!, ['const'], 'the partition format');
  expect(format!.const, 'the partition format value').toBe(RESEARCH_PARTITION_FORMAT);
  // The chapters are a non-empty list of unique chapter objects.
  const chapters = node.properties?.['chapters'];
  expect(chapters, 'the partition chapters').toBeDefined();
  expectExactKeywords(chapters!, ['type', 'minItems', 'uniqueItems', 'items'], 'the partition chapters');
  expect(chapters!.type, 'the partition chapters type').toBe('array');
  expect(chapters!.minItems, 'the partition chapters minItems').toBe(1);
  expect(chapters!.uniqueItems, 'the partition chapters uniqueItems').toBe(true);
  // Every chapter is closed and carries exactly its ordered paragraph ids.
  const chapter = chapters!.items;
  expect(chapter, 'the chapter item schema').toBeDefined();
  expectExactKeywords(chapter!, ['type', 'additionalProperties', 'properties', 'required'], 'the chapter item');
  // The chapter object type is REQUIRED as well: an omitted `type` would let a chapter
  // that is not an object at all pass this guard.
  expect(chapter!.type, 'the chapter item type').toBe('object');
  expect(chapter!.additionalProperties, 'the chapter item additionalProperties').toBe(false);
  expect(Object.keys(chapter!.properties ?? {}).sort(), 'the chapter item property names').toEqual(['paragraph_ids']);
  expect([...(chapter!.required ?? [])].sort(), 'the chapter item required names').toEqual(['paragraph_ids']);
  // The paragraph ids are the frozen contract's own ids, each chapter non-empty and unique.
  const paragraphIds = chapter!.properties?.['paragraph_ids'];
  expect(paragraphIds, 'the paragraph ids').toBeDefined();
  expectExactKeywords(paragraphIds!, ['type', 'minItems', 'uniqueItems', 'items'], 'the paragraph ids');
  expect(paragraphIds!.type, 'the paragraph ids type').toBe('array');
  expect(paragraphIds!.minItems, 'the paragraph ids minItems').toBe(1);
  expect(paragraphIds!.uniqueItems, 'the paragraph ids uniqueItems').toBe(true);
  // The paragraph id itself is a typed string with the frozen contract's own pattern.
  const paragraphId = paragraphIds!.items;
  expect(paragraphId, 'the paragraph id item').toBeDefined();
  expectExactKeywords(paragraphId!, ['type', 'pattern'], 'the paragraph id item');
  expect(paragraphId!.type, 'the paragraph id item type').toBe('string');
  expect(paragraphId!.pattern, 'the paragraph id item pattern').toBe(PARAGRAPH_ID_PATTERN);
}

/**
 * The only permitted delta on `$defs/ResearchInputs` (MAIN, C-2): the reviewed optional
 * `chapter_partition` property, whose schema is the B2 contract definition.
 *
 * Removing or changing any other property, constraint or definition of `ResearchInputs`
 * fails here, and so does the partition's own schema drifting from the contract.
 */
function expectResearchInputsDelta(before: SchemaNode, after: SchemaNode, partitionDefinition: SchemaNode | undefined): void {
  // The property set is the baseline's plus exactly the one reviewed property.
  expect(Object.keys(after.properties ?? {}).sort(), 'the ResearchInputs property names').toEqual(
    [...Object.keys(before.properties ?? {}), RESEARCH_PARTITION_PROPERTY].sort(),
  );
  // Apart from that property the definition is field-by-field the frozen baseline
  // (`required` compared as a set, key order never deciding).
  const { [RESEARCH_PARTITION_PROPERTY]: _reviewed, ...propertiesWithoutPartition } = after.properties ?? {};
  expectCanonical({ ...after, properties: propertiesWithoutPartition }, before, 'the ResearchInputs definition');
  // The partition definition itself is the B2 contract definition, closed and exact.
  expect(partitionDefinition, RESEARCH_PARTITION_DEFINITION).toBeDefined();
  expectChapterPartitionSchema(partitionDefinition!);
  // The property is exactly a single-key reference wrapper (MAIN D-c): no sibling keyword
  // rides along with it, and the inline form is not a second spelling of the contract.
  const partition = after.properties?.[RESEARCH_PARTITION_PROPERTY];
  expect(partition, 'the chapter partition property').toBeDefined();
  expectExactKeywords(partition!, ['$ref'], 'the chapter partition reference wrapper');
  expect(partition!.$ref, 'the chapter partition reference target').toBe(`#/$defs/${RESEARCH_PARTITION_DEFINITION}`);
}

/**
 * NL-012: the real production validator against the researched local library.
 *
 * The short film brief keeps its 64 bound; the research brief now carries the whole
 * local library. These are real validateAgentDefinition calls against a real brief,
 * not schema reads.
 */
describe('the research brief local asset bound', () => {
  const localAssetIds = (count: number): string[] =>
    Array.from({ length: count }, (_, index) => `asset-${String(index).padStart(4, '0')}`);

  const source = '/mnt/c/workspace/videoworkline/Narralens/docs/execution/chat-to-video-v1/inputs/china-us-2040/original-brief.json';
  const briefs = async (): Promise<{ research: Record<string, unknown>; short: Record<string, unknown> }> => {
    const raw = parseConversationBrief(await readFile(source));
    const research = prepareConversationBrief(raw, 'chaptered_research').intake_request!.brief as Record<string, unknown>;
    const { intake_profile, conversation_content, conversation_digest, ...short } = research;
    return { research, short: { ...short, duration_seconds: 120 } };
  };

  it('accepts 64 local assets and rejects 65 in the short film brief', async () => {
    const { short } = await briefs();
    expect(() => validateAgentDefinition('ShortFilmBrief', { ...short, local_asset_ids: localAssetIds(64) })).not.toThrow();
    expect(() => validateAgentDefinition('ShortFilmBrief', { ...short, local_asset_ids: localAssetIds(65) })).toThrow();
  });

  it('accepts 129 and 131 local assets and rejects 132 in the research brief', async () => {
    const { research } = await briefs();
    expect(() => validateAgentDefinition('ResearchBrief', { ...research, local_asset_ids: localAssetIds(129) })).not.toThrow();
    expect(() => validateAgentDefinition('ResearchBrief', { ...research, local_asset_ids: localAssetIds(131) })).not.toThrow();
    expect(() => validateAgentDefinition('ResearchBrief', { ...research, local_asset_ids: localAssetIds(132) })).toThrow();
  });
});
