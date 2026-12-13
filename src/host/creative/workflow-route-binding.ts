import type { Ref, RunPrepare, Storyboard } from '../../contracts/agent-driven-types.js';
import { validateAgentDefinition } from '../../contracts/agent-driven-validator.js';
import type { WorkflowRouteBindingInput } from '../../contracts/workflow-route-contract.js';
import { canonicalDigest } from './digest.js';
import type { ProductTransaction } from './product-repository.js';
import { ProductError, type TrustedCallerContext } from './trusted-context.js';
import { applyWorkflowChartAccent } from './workflow-route-storyboard.js';
import type { WorkflowTemplateStore } from './workflow-template-store.js';

/** The bound route is a contract DTO: the App names it and the Host verifies it, so the
 * shape is owned by the contract layer and only re-exported here. */
export type { WorkflowRouteBindingInput };

function storyboard(tx: ProductTransaction, request: RunPrepare, ref: Ref): Storyboard {
  const record = tx.get('artifact_version', {
    project_id: request.project_id, artifact_id: ref.id, version: ref.version,
  });
  if (record?.kind !== 'storyboard' || record.input_digest !== request.input_digest ||
      record.content_digest !== ref.sha256 || canonicalDigest(record.content_json) !== ref.sha256) {
    throw new ProductError('REVIEW_STALE', 'Workflow route storyboard does not match the current project input and artifact');
  }
  return validateAgentDefinition<Storyboard>('Storyboard', record.content_json);
}

export function verifyWorkflowRouteBinding(
  tx: ProductTransaction,
  store: WorkflowTemplateStore,
  caller: TrustedCallerContext,
  request: RunPrepare,
  binding: WorkflowRouteBindingInput,
) {
  if (request.template_id !== 'personal-short-film') {
    throw new ProductError('CAPABILITY_UNAVAILABLE', 'Reusable routes require the registered short-film executor');
  }
  const route = store.read(caller, binding.template_id, binding.version);
  if (!route.published || route.definition_sha256 !== binding.definition_sha256) {
    throw new ProductError('REVIEW_STALE', 'The selected workflow route version is not the published version shown');
  }
  const affected = canonicalDigest(binding.storyboard_ref);
  storyboard(tx, request, binding.storyboard_ref);
  const source = storyboard(tx, request, binding.source_storyboard_ref);
  const expected = applyWorkflowChartAccent(source, binding.accent_target, route.definition.chart_accent);
  if (canonicalDigest(expected) !== binding.storyboard_ref.sha256) {
    throw new ProductError('REVIEW_STALE', 'The produced storyboard does not implement the published route parameter');
  }
  const planned = request.input_refs.filter(ref =>
    tx.get('artifact_version', { project_id: request.project_id, artifact_id: ref.id, version: ref.version })?.kind === 'storyboard');
  if (planned.length !== 1 || canonicalDigest(planned[0]) !== affected) {
    throw new ProductError('REVIEW_STALE', 'Run preparation requires exactly the storyboard bound to this route');
  }
  return {
    ...binding,
    chart_accent: route.definition.chart_accent,
    narrative: route.definition.narrative,
  };
}
