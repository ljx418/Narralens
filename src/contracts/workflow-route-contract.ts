import Ajv2020 from 'ajv/dist/2020.js';
import addFormats from 'ajv-formats';
import baseSchema from '../../contracts/agent-driven-a.schema.json' with { type: 'json' };
import type { Ref, RunPrepare, WorkflowRun } from './agent-driven-types.js';
import { AgentContractError } from './agent-driven-validator.js';

/**
 * The workflow route DTO family.
 *
 * These shapes cross the Host boundary in both directions: the App reads and writes them,
 * the Host stores and binds them, and both sides name the same type. They live in the
 * contract layer so that no App module has to import a Host module to name a route, and
 * so that exactly one definition of each shape exists.
 *
 * The Host keeps its own validators and its own store; it imports these types and
 * re-exports them, and it never writes a second copy of them.
 */

/** One authored route node. The only fields a node record may carry. */
export interface WorkflowTemplateNode {
  readonly id: string;
  readonly after: readonly string[];
  readonly capabilities: readonly string[];
}

/** An ordered list of route nodes. */
export type WorkflowTemplateGraph = readonly WorkflowTemplateNode[];

/** The target the one controlled route parameter applies to. */
export interface WorkflowChartAccentTarget {
  readonly scene_id: string;
  readonly layer_id: string;
  readonly primitive_indices: readonly number[];
}

/** The authored parameters of one reusable route version. */
export interface WorkflowRouteDefinition {
  readonly title: string;
  readonly narrative: 'evidence_first' | 'concept_first';
  readonly chart_accent: 'amber' | 'teal';
  readonly nodes: WorkflowTemplateGraph;
}

/** One stored route version, exactly as it is read back. */
export interface WorkflowRouteVersion {
  readonly template_id: string;
  readonly version: number;
  readonly parent_version: number | null;
  readonly definition_sha256: string;
  readonly definition: WorkflowRouteDefinition;
  readonly executor: { readonly template_id: 'personal-short-film'; readonly template_version: 1; readonly execution_digest: string };
  readonly published: boolean;
}

/** The route a prepared run is bound to. */
export interface WorkflowRouteBindingInput {
  readonly template_id: string;
  readonly version: number;
  readonly definition_sha256: string;
  readonly source_storyboard_ref: Ref;
  readonly storyboard_ref: Ref;
  readonly accent_target: WorkflowChartAccentTarget;
}

const text = { type: 'string' } as const;
const hash = { ...text, pattern: '^[0-9a-f]{64}$' } as const;
const id = { ...text, pattern: '^route-[0-9a-f-]{36}$' } as const;
const version = { type: 'integer', minimum: 1, maximum: Number.MAX_SAFE_INTEGER } as const;
const key = { ...text, pattern: '^[A-Za-z0-9._:-]{1,128}$' } as const;
const accent = { type: 'string', enum: ['amber', 'teal'] } as const;
const ref = { $ref: baseSchema.$id + '#/$defs/Ref' } as const;
function fields<const T extends Record<string, unknown>>(properties: T) {
  return { type: 'object', properties, required: Object.keys(properties), additionalProperties: false } as const;
}
const definition = fields({
  title: { ...text, minLength: 1, maxLength: 80 },
  narrative: { type: 'string', enum: ['evidence_first', 'concept_first'] },
  chart_accent: accent,
  nodes: { type: 'array', minItems: 1, maxItems: 16, items: fields({
    id: { ...text, pattern: '^[a-z][a-z0-9-]{0,31}$' },
    after: { type: 'array', maxItems: 16, items: text },
    capabilities: { type: 'array', maxItems: 16, items: text },
  }) },
});
const routeRef = { template_id: id, version, definition_sha256: hash };
const result = fields({
  ...routeRef,
  parent_version: { anyOf: [version, { type: 'null' }] },
  definition,
  published: { type: 'boolean' },
  executor: fields({
    template_id: { const: 'personal-short-film' },
    template_version: { const: 1 },
    execution_digest: hash,
  }),
});
const binding = fields({
  ...routeRef,
  source_storyboard_ref: ref,
  storyboard_ref: ref,
  accent_target: fields({
    scene_id: { ...text, minLength: 1, maxLength: 128 },
    layer_id: { ...text, minLength: 1, maxLength: 128 },
    primitive_indices: { type: 'array', minItems: 1, maxItems: 128, items: { type: 'integer', minimum: 0, maximum: 10000 } },
  }),
});
const runSchema = { $ref: baseSchema.$id + '#/$defs/WorkflowRun' } as const;

export const WORKFLOW_ROUTE_PATH = '/api/agent/v1/workflow-routes/';
export const WORKFLOW_ROUTE_OPERATIONS = {
  'workflow.route.list': {
    name: 'list', tool: 'narralens_workflow_route_list',
    input: fields({}),
    output: fields({ routes: { type:'array', maxItems:32, items:result } }),
  },
  'workflow.route.save': {
    name: 'save', tool: 'narralens_workflow_route_save',
    input: fields({
      template_id: { anyOf: [id, { type: 'null' }] },
      expected_version: { ...version, minimum: 0 },
      definition,
      idempotency_key: key,
    }), output: result,
  },
  'workflow.route.read': {
    name: 'read', tool: 'narralens_workflow_route_read', input: fields({ template_id: id, version }), output: result,
  },
  'workflow.route.publish': {
    name: 'publish', tool: null, input: fields({
      template_id: id, expected_version: version, definition_sha256: hash, idempotency_key: key,
    }), output: result,
  },
  'workflow.route.prepare': {
    name: 'prepare', tool: 'narralens_workflow_route_prepare', input: fields({
      request: { $ref: baseSchema.$id + '#/$defs/RunPrepare' },
      binding,
    }), output: runSchema,
  },
} as const;

export interface WorkflowRoutePorts {
  'workflow.route.list': (input: Record<string, never>) => Promise<{routes: WorkflowRouteVersion[]}>;
  'workflow.route.save': (input: { template_id: string | null; expected_version: number; definition: WorkflowRouteDefinition; idempotency_key: string }) => Promise<WorkflowRouteVersion>;
  'workflow.route.read': (input: { template_id: string; version: number }) => Promise<WorkflowRouteVersion>;
  'workflow.route.publish': (input: { template_id: string; expected_version: number; definition_sha256: string; idempotency_key: string }) => Promise<WorkflowRouteVersion>;
  'workflow.route.prepare': (input: { request: RunPrepare; binding: WorkflowRouteBindingInput }) => Promise<WorkflowRun>;
}
export type WorkflowRouteOperation = keyof WorkflowRoutePorts;

export function isWorkflowRouteOperation(id: string): id is WorkflowRouteOperation {
  return Object.hasOwn(WORKFLOW_ROUTE_OPERATIONS, id);
}

const ajv = new Ajv2020({ strict: true, allErrors: true });
addFormats(ajv);
ajv.addSchema(baseSchema);

function validate(operation: WorkflowRouteOperation, side: 'input' | 'output', value: unknown): void {
  const schema = WORKFLOW_ROUTE_OPERATIONS[operation][side];
  const check = ajv.compile(schema);
  if (!check(value)) throw new AgentContractError(operation, [...(check.errors ?? [])]);
}

export function validateWorkflowRouteInput<K extends WorkflowRouteOperation>(id: K, value: unknown): Parameters<WorkflowRoutePorts[K]>[0] {
  validate(id, 'input', value);
  return value as Parameters<WorkflowRoutePorts[K]>[0];
}
export function validateWorkflowRouteOutput<K extends WorkflowRouteOperation>(id: K, value: unknown): Awaited<ReturnType<WorkflowRoutePorts[K]>> {
  validate(id, 'output', value);
  return value as Awaited<ReturnType<WorkflowRoutePorts[K]>>;
}
