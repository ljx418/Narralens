import type { FixedWorkflowVersion, RunGate, RunScope } from '../../contracts/agent-driven-types.js';
import { canonicalDigest, FIXED_PLAN, FIXED_PLAN_EXECUTION_DIGEST } from './digest.js';
import type { FixedPlan } from './product-repository.js';
import { ProductError } from './trusted-context.js';

/** A second fixed profile for the approved personal V1. Never edits the legacy
 * golden or auto-accepts its chapter/cover gates. No arbitrary workflow input. */
export const PERSONAL_PLAN = {
  template_id: 'personal-short-film', template_version: 1,
  stages: [
    { id: 'definition', after: [] },
    { id: 'sample', after: ['definition'], review: 'sample' },
    { id: 'delivery', after: ['sample'], review: 'qc' },
  ],
  capabilities: ['clip.prepare', 'snapshot.render', 'qc.inspect', 'delivery.package'],
  stability_skip: false, dynamic_patch: false, paid: false,
  external_write: false, runtime_mutation: false,
} as const satisfies FixedPlan;

/** Independently computed with Python's sorted-key UTF-8 JSON and SHA256. */
export const PERSONAL_PLAN_DIGEST = '4359ab2f62a1fec87610dc02c9b13feb8177333f7638ad3e232339e80930311f';
/** Research is an explicit fixed profile; its first-chapter review cannot be skipped. */
export const RESEARCH_PLAN = {
 template_id:'personal-research-film',template_version:1,
 stages:[{id:'definition',after:[]},{id:'sample',after:['definition'],review:'sample'},
 {id:'first_chapter',after:['sample'],review:'first_chapter'},{id:'chapters',after:['first_chapter'],review:'chapter_pack'},
 {id:'delivery',after:['chapters'],review:'qc'}],
 capabilities:['clip.prepare','snapshot.render','qc.inspect','delivery.package'],
 stability_skip:false,dynamic_patch:false,paid:false,external_write:false,runtime_mutation:false,
 limits:{fps:30,max_frames:108000},
} as const satisfies FixedPlan;
export const RESEARCH_PLAN_DIGEST='1ea58843a3acd145b36adca1038fcece4c72e239ce5cd0a668da665a6464961c';
type SelectIdentity<T> = T extends RunScope ? Pick<T, 'template_id' | 'template_version' | 'execution_digest'> : never;
type Identity = SelectIdentity<RunScope>;
export interface ExecutionProfile {
  readonly plan: FixedPlan;
  readonly workflow: FixedWorkflowVersion;
  readonly gates: readonly RunGate['kind'][];
}
const LEGACY: ExecutionProfile = {
  plan: FIXED_PLAN,
  workflow: { template_id: 'local-short-film', template_version: 1,
    execution_digest: FIXED_PLAN_EXECUTION_DIGEST,
    stage_ids: ['definition', 'sample', 'first_chapter', 'chapters', 'cover', 'delivery'],
    capability_ids: ['clip.prepare', 'snapshot.render', 'qc.inspect', 'delivery.package'],
    status: 'published', composition: 'fixed_a' },
  gates: ['definition', 'sample', 'first_chapter', 'chapter_pack', 'cover', 'qc', 'adoption'],
};
const PERSONAL: ExecutionProfile = {
  plan: PERSONAL_PLAN,
  workflow: { template_id: 'personal-short-film', template_version: 1, execution_digest: PERSONAL_PLAN_DIGEST,
    stage_ids: ['definition', 'sample', 'delivery'],
    capability_ids: ['clip.prepare', 'snapshot.render', 'qc.inspect', 'delivery.package'],
    status: 'published', composition: 'fixed_personal_v1' },
  gates: ['definition', 'sample', 'qc', 'adoption'],
};

const RESEARCH:ExecutionProfile={
 plan:RESEARCH_PLAN,
 workflow:{template_id:'personal-research-film',template_version:1,execution_digest:RESEARCH_PLAN_DIGEST,
 stage_ids:['definition','sample','first_chapter','chapters','delivery'],
 capability_ids:['clip.prepare','snapshot.render','qc.inspect','delivery.package'],status:'published',composition:'fixed_research_v1'},
 gates:['definition','sample','first_chapter','chapter_pack','qc','adoption'],
};
export function executionProfile(template: string): ExecutionProfile {
  const profile = template === 'local-short-film' ? LEGACY : template === 'personal-short-film' ? PERSONAL : template === 'personal-research-film' ? RESEARCH : undefined;
  if (!profile || canonicalDigest(profile.plan) !== profile.workflow.execution_digest)
    throw new ProductError('CAPABILITY_UNAVAILABLE', 'No registered fixed execution profile');
  // Callers cannot mutate the registry through a returned object.
  return structuredClone(profile);
}

export function executionIdentity(template: string): Identity {
  const workflow = executionProfile(template).workflow;
  if (workflow.template_id === 'local-short-film') return {template_id: workflow.template_id, template_version: 1, execution_digest: workflow.execution_digest};
  if(workflow.template_id==='personal-short-film')return {template_id:workflow.template_id,template_version:1,execution_digest:workflow.execution_digest};
  return {template_id: workflow.template_id, template_version: 1, execution_digest: workflow.execution_digest};
}

/** Correlate all three identities. Membership of a plan digest alone would let
 * one profile execute under the other profile's authorization. */
export function registeredExecutionPlanMatches(plan: unknown, scope: unknown): boolean {
  if (!scope || typeof scope !== 'object') return false;
  const value = scope as Partial<Identity>;
  try {
    const profile = executionProfile(String(value.template_id));
    return value.template_version === 1 && value.execution_digest === profile.workflow.execution_digest
      && canonicalDigest(plan) === profile.workflow.execution_digest;
  } catch { return false; }
}
