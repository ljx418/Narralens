/**
 * NL-010 · personal-research-film v2 · the frozen profile inputs.
 *
 * These are the exact bytes the v2 additive schema migration writes and the chain
 * verifier checks. They live in their own module on purpose: this file registers no
 * profile, resolves no template and authorises no Run. The shipped v1 registry
 * (`execution-profile.ts`) keeps exactly the authority it has today, and a v2 Run stays
 * unauthorised until the dispatch ticket freezes that decision.
 *
 * Every digest below is recomputed from the literal next to it and compared with the
 * frozen constant, so a byte that drifts cannot travel into the database unnoticed.
 */

import { canonicalDigest, canonicalJson } from './digest.js';
import { executionProfile } from './execution-profile.js';

/** The template the v2 profile belongs to. The v1 profile keeps the same template id. */
export const RESEARCH_V2_TEMPLATE_ID = 'personal-research-film';
/** The single identity of the v2 receipt namespace. */
export const RESEARCH_V2_RECEIPT_ID = 'personal-research-film@2';
/** The capability the v2 template row carries, exactly as the v1 research row does. */
export const RESEARCH_V2_CAPABILITY_ID = 'clip.prepare';
export const RESEARCH_V2_CAPABILITY_VERSION = '1';

/** The v1 research plan digest. The v2 row's parent is bound to exactly this tuple. */
export const RESEARCH_PLAN_DIGEST_V1 = '1ea58843a3acd145b36adca1038fcece4c72e239ce5cd0a668da665a6464961c';

/**
 * The v2 plan. It is the v1 research plan plus one `cover` stage between the accepted
 * chapter package and delivery; every other stage, capability and limit is byte-equal
 * to v1.
 */
export interface ResearchV2Plan {
  readonly template_id: 'personal-research-film';
  readonly template_version: 2;
  readonly stages: ReadonlyArray<{
    readonly id: 'definition' | 'sample' | 'first_chapter' | 'chapters' | 'cover' | 'delivery';
    readonly after: ReadonlyArray<string>;
    readonly review?: 'sample' | 'first_chapter' | 'chapter_pack' | 'cover' | 'qc';
  }>;
  readonly capabilities: ReadonlyArray<'clip.prepare' | 'snapshot.render' | 'qc.inspect' | 'delivery.package'>;
  readonly stability_skip: false;
  readonly dynamic_patch: false;
  readonly paid: false;
  readonly external_write: false;
  readonly runtime_mutation: false;
  readonly limits: { readonly fps: 30; readonly max_frames: 108000 };
}

export const RESEARCH_PLAN_V2: ResearchV2Plan = {
  template_id: 'personal-research-film',
  template_version: 2,
  stages: [
    { id: 'definition', after: [] },
    { id: 'sample', after: ['definition'], review: 'sample' },
    { id: 'first_chapter', after: ['sample'], review: 'first_chapter' },
    { id: 'chapters', after: ['first_chapter'], review: 'chapter_pack' },
    { id: 'cover', after: ['chapters'], review: 'cover' },
    { id: 'delivery', after: ['chapters', 'cover'], review: 'qc' },
  ],
  capabilities: ['clip.prepare', 'snapshot.render', 'qc.inspect', 'delivery.package'],
  stability_skip: false,
  dynamic_patch: false,
  paid: false,
  external_write: false,
  runtime_mutation: false,
  limits: { fps: 30, max_frames: 108000 },
};

/** The canonical digest of {@link RESEARCH_PLAN_V2}. */
export const RESEARCH_PLAN_V2_DIGEST = '43770358375e06b378909f1fe5668aaf5fb345f3619c5f6d063e0ebc607f7edc';

/**
 * The v2 workflow definition, exactly as it is stored in
 * `cp_a0_template_version.definition_json`.
 */
export const RESEARCH_V2_WORKFLOW = {
  template_id: 'personal-research-film',
  template_version: 2,
  execution_digest: '43770358375e06b378909f1fe5668aaf5fb345f3619c5f6d063e0ebc607f7edc',
  stage_ids: ['definition', 'sample', 'first_chapter', 'chapters', 'cover', 'delivery'],
  capability_ids: ['clip.prepare', 'snapshot.render', 'qc.inspect', 'delivery.package'],
  status: 'published',
  composition: 'fixed_research_v2',
} as const;

/** The canonical text of {@link RESEARCH_V2_WORKFLOW}; the stored bytes. */
export const RESEARCH_V2_WORKFLOW_JSON =
  '{"capability_ids":["clip.prepare","snapshot.render","qc.inspect","delivery.package"],"composition":"fixed_research_v2","execution_digest":"43770358375e06b378909f1fe5668aaf5fb345f3619c5f6d063e0ebc607f7edc","stage_ids":["definition","sample","first_chapter","chapters","cover","delivery"],"status":"published","template_id":"personal-research-film","template_version":2}';

/** The SHA-256 of {@link RESEARCH_V2_WORKFLOW_JSON}. */
export const RESEARCH_V2_WORKFLOW_DIGEST = '8d2ba0d24b46c4678e7ea8758e00772fe4aa9fa293dd00d433fc14b95f19af89';

/**
 * The canonical text of the shipped v1 research workflow. The lazily written v1
 * template row stores exactly these bytes, so the v2 migration can reproduce the
 * historical row byte for byte when the lazy baseline is missing.
 */
export const RESEARCH_V1_WORKFLOW_JSON =
  '{"capability_ids":["clip.prepare","snapshot.render","qc.inspect","delivery.package"],"composition":"fixed_research_v1","execution_digest":"1ea58843a3acd145b36adca1038fcece4c72e239ce5cd0a668da665a6464961c","stage_ids":["definition","sample","first_chapter","chapters","delivery"],"status":"published","template_id":"personal-research-film","template_version":1}';

/** The SHA-256 of {@link RESEARCH_V1_WORKFLOW_JSON}. */
export const RESEARCH_V1_WORKFLOW_DIGEST = '590c2768b3a8eaa6fe2bd7b35db3433ff2fb8cc68dc54c51250eb91e03627ce0';

/**
 * The v2 gate list.
 *
 * A gate list is not part of a `FixedPlan`, so the plan digest does not cover it. It is
 * bound here instead: {@link planGateList} derives the list from the plan itself, and
 * the derivation is what makes the list a function of the plan digest rather than a
 * second, free-floating fact.
 */
export const RESEARCH_V2_GATES = [
  'definition',
  'sample',
  'first_chapter',
  'chapter_pack',
  'cover',
  'qc',
  'adoption',
] as const;

/** The canonical digest of {@link RESEARCH_V2_GATES}. */
export const RESEARCH_V2_GATES_DIGEST = '11234a63e9fc29293cca3eff049d0970b73ade7883eceae2a22aa04edf9c795c';

/**
 * The gate list a plan implies: the definition gate, then one gate per reviewed stage,
 * then the adoption gate.
 *
 * The order is the stage order, so a plan that moves a stage moves its gate with it.
 */
export function planGateList(plan: {
  readonly stages: ReadonlyArray<{ readonly id: string; readonly review?: string }>;
}): readonly string[] {
  const gates: string[] = ['definition'];
  for (const stage of plan.stages) if (stage.review) gates.push(stage.review);
  gates.push('adoption');
  return gates;
}

/**
 * Fails closed when a frozen byte drifted from the digest that names it.
 *
 * The check is cheap and runs at the start of every migration and every verification,
 * so a drifted literal can never reach a database.
 */
export function assertResearchV2Inputs(): void {
  if (canonicalDigest(RESEARCH_PLAN_V2) !== RESEARCH_PLAN_V2_DIGEST) {
    throw new Error('RESEARCH_V2_PLAN_DIGEST_DRIFT');
  }
  if (canonicalJson(RESEARCH_V2_WORKFLOW) !== RESEARCH_V2_WORKFLOW_JSON) {
    throw new Error('RESEARCH_V2_WORKFLOW_DRIFT');
  }
  if (canonicalDigest(RESEARCH_V2_GATES) !== RESEARCH_V2_GATES_DIGEST) {
    throw new Error('RESEARCH_V2_GATES_DIGEST_DRIFT');
  }
  const derived = planGateList(RESEARCH_PLAN_V2);
  if (JSON.stringify(derived) !== JSON.stringify(RESEARCH_V2_GATES)) {
    throw new Error('RESEARCH_V2_GATES_NOT_DERIVED');
  }
  // The historical v1 row is only history if it is byte-equal to the bytes the
  // product writes lazily, so the two are compared instead of copied.
  if (canonicalJson(executionProfile(RESEARCH_V2_TEMPLATE_ID).workflow) !== RESEARCH_V1_WORKFLOW_JSON) {
    throw new Error('RESEARCH_V1_WORKFLOW_DRIFT');
  }
}
