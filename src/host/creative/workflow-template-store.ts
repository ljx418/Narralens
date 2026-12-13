import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type { WorkflowRouteDefinition, WorkflowRouteVersion } from '../../contracts/workflow-route-contract.js';
import { OperationIdempotencyStore } from '../projects/operation-idempotency-store.js';
import type { RevisionStore } from '../projects/revision-store.js';
import { canonicalDigest, canonicalJson } from './digest.js';
import { PERSONAL_PLAN, PERSONAL_PLAN_DIGEST } from './execution-profile.js';
import { isTrustedCallerContext, isTrustedUi, ProductError, type TrustedCallerContext } from './trusted-context.js';
import { validateWorkflowTemplateGraph, type WorkflowTemplateGraph } from './workflow-template-graph.js';

/** The stored route version and its authored definition are contract DTOs: the App reads
 * them and this store writes them, so the shapes are owned by the contract layer and only
 * re-exported here. The store keeps its own validation and its own persistence. */
export type { WorkflowRouteDefinition, WorkflowRouteVersion };

const stages: WorkflowTemplateGraph = [
  { id: 'definition', after: [], capabilities: [] },
  { id: 'sample', after: ['definition'], capabilities: ['clip.prepare', 'snapshot.render'] },
  { id: 'delivery', after: ['sample'], capabilities: ['qc.inspect', 'delivery.package'] },
];
const stageDigest = canonicalDigest(stages);
const capabilities = new Set<string>(PERSONAL_PLAN.capabilities);
const idPattern = /^route-[0-9a-f-]{36}$/;
const keyPattern = /^[A-Za-z0-9._:-]{1,128}$/;

const ddl = `
CREATE TABLE IF NOT EXISTS personal_workflow_route_version(
  owner TEXT NOT NULL, template_id TEXT NOT NULL, version INTEGER NOT NULL CHECK(version>0),
  definition_sha256 TEXT NOT NULL CHECK(length(definition_sha256)=64),
  definition_json TEXT NOT NULL CHECK(json_valid(definition_json)),
  PRIMARY KEY(owner,template_id,version)
);
CREATE TABLE IF NOT EXISTS personal_workflow_route_publication(
  owner TEXT NOT NULL, template_id TEXT NOT NULL, version INTEGER NOT NULL,
  PRIMARY KEY(owner,template_id,version),
  FOREIGN KEY(owner,template_id,version) REFERENCES personal_workflow_route_version(owner,template_id,version)
);
CREATE TRIGGER IF NOT EXISTS personal_workflow_route_version_no_update
  BEFORE UPDATE ON personal_workflow_route_version BEGIN SELECT RAISE(ABORT,'IMMUTABLE_WORKFLOW_ROUTE_VERSION'); END;
CREATE TRIGGER IF NOT EXISTS personal_workflow_route_version_no_delete
  BEFORE DELETE ON personal_workflow_route_version BEGIN SELECT RAISE(ABORT,'IMMUTABLE_WORKFLOW_ROUTE_VERSION'); END;
CREATE TRIGGER IF NOT EXISTS personal_workflow_route_publication_no_update
  BEFORE UPDATE ON personal_workflow_route_publication BEGIN SELECT RAISE(ABORT,'IMMUTABLE_WORKFLOW_ROUTE_PUBLICATION'); END;
CREATE TRIGGER IF NOT EXISTS personal_workflow_route_publication_no_delete
  BEFORE DELETE ON personal_workflow_route_publication BEGIN SELECT RAISE(ABORT,'IMMUTABLE_WORKFLOW_ROUTE_PUBLICATION'); END;
`;

function decodeDefinition(input: unknown): WorkflowRouteDefinition {
  if (!input || typeof input !== 'object' ||
      Object.keys(input).sort().join(',') !== 'chart_accent,narrative,nodes,title') {
    throw new ProductError('INVALID_REQUEST', 'Invalid workflow route fields');
  }
  const { title, narrative, chart_accent, nodes } = input as Record<string, unknown>;
  if (typeof title !== 'string' || !title.trim() || title.length > 80 ||
      (narrative !== 'evidence_first' && narrative !== 'concept_first') ||
      (chart_accent !== 'amber' && chart_accent !== 'teal')) {
    throw new ProductError('INVALID_REQUEST', 'Invalid workflow route parameters');
  }
  const graph = validateWorkflowTemplateGraph(nodes, capabilities);
  if (canonicalDigest(graph) !== stageDigest) {
    throw new ProductError('CAPABILITY_UNAVAILABLE', 'Workflow route must preserve the registered short-film execution stages');
  }
  return { title, narrative, chart_accent, nodes: graph };
}

function authenticate(caller: TrustedCallerContext): string {
  if (!isTrustedCallerContext(caller) || caller.channel === 'native_bridge') {
    throw new ProductError('ORIGIN_REJECTED', 'An authenticated workflow caller is required');
  }
  return caller.principal_id;
}

/** A reusable route is authoring data within the existing Host database.
 * The immutable fixed executor and its grants remain the authority for all rendering.
 */
export class WorkflowTemplateStore {
  readonly #db: DatabaseSync;
  readonly #commands: OperationIdempotencyStore;

  constructor(private readonly revisions: RevisionStore) {
    this.#db = revisions.compose(db => { db.exec(ddl); return db; });
    this.#commands = new OperationIdempotencyStore(this.#db);
  }

  save(caller: TrustedCallerContext, input: { template_id: string | null; expected_version: number; definition: unknown; idempotency_key: string }): WorkflowRouteVersion {
    const owner = authenticate(caller);
    const { template_id, expected_version, idempotency_key } = input;
    if (!Number.isSafeInteger(expected_version) || expected_version < 0 ||
        (template_id === null ? expected_version !== 0 : !idPattern.test(template_id))) {
      throw new ProductError('INVALID_REQUEST', 'Invalid workflow route version');
    }
    const definition = decodeDefinition(input.definition);
    const definition_sha256 = canonicalDigest(definition);
    return this.#command(owner, 'save', idempotency_key, { template_id, expected_version, definition_sha256 }, () => {
      const templateId = template_id ?? `route-${randomUUID()}`;
      const latest = this.#latest(owner, templateId);
      if (template_id !== null && latest === 0) throw new ProductError('NOT_FOUND', 'Workflow route was not found');
      this.#assertVersion(expected_version, latest);
      const version = latest + 1;
      this.#db.prepare('INSERT INTO personal_workflow_route_version VALUES (?, ?, ?, ?, ?)')
        .run(owner, templateId, version, definition_sha256, canonicalJson(definition));
      return this.#read(owner, templateId, version);
    });
  }

  read(caller: TrustedCallerContext, templateId: string, version: number): WorkflowRouteVersion {
    return this.#read(authenticate(caller), templateId, version);
  }

  list(caller: TrustedCallerContext): WorkflowRouteVersion[] {
    const owner = authenticate(caller);
    return this.#db.prepare(`
      SELECT template_id, max(version) AS version
      FROM personal_workflow_route_version
      WHERE owner=? GROUP BY template_id ORDER BY max(rowid) DESC LIMIT 32
    `).all(owner).map(row => this.#read(owner, String(row.template_id), Number(row.version)));
  }

  publish(caller: TrustedCallerContext, input: { template_id: string; expected_version: number; definition_sha256: string; idempotency_key: string }): WorkflowRouteVersion {
    const owner = authenticate(caller);
    if (!isTrustedUi(caller)) throw new ProductError('APPROVAL_REQUIRED', 'Publish requires a trusted workbench confirmation');
    const { template_id, expected_version, definition_sha256, idempotency_key } = input;
    const request = { template_id, expected_version, definition_sha256 };
    return this.#command(owner, 'publish', idempotency_key, request, () => {
      const version = this.#read(owner, template_id, expected_version);
      this.#assertVersion(expected_version, this.#latest(owner, template_id));
      if (version.definition_sha256 !== definition_sha256) throw new ProductError('REVIEW_STALE', 'The displayed workflow route has changed');
      if (!version.published) {
        this.#db.prepare('INSERT INTO personal_workflow_route_publication VALUES (?, ?, ?)')
          .run(owner, template_id, expected_version);
      }
      return { ...version, published: true };
    });
  }

  #read(owner: string, templateId: string, version: number): WorkflowRouteVersion {
    if (!idPattern.test(templateId) || !Number.isSafeInteger(version) || version < 1) {
      throw new ProductError('INVALID_REQUEST', 'Invalid workflow route version');
    }
    const row = this.#db.prepare(`
      SELECT v.definition_sha256, v.definition_json, p.version AS published_version
      FROM personal_workflow_route_version AS v
      LEFT JOIN personal_workflow_route_publication AS p USING (owner, template_id, version)
      WHERE v.owner=? AND v.template_id=? AND v.version=?
    `).get(owner, templateId, version);
    if (!row) throw new ProductError('NOT_FOUND', 'Workflow route version was not found');
    const definition = decodeDefinition(JSON.parse(String(row.definition_json)));
    const definition_sha256 = canonicalDigest(definition);
    if (definition_sha256 !== row.definition_sha256) throw new ProductError('CAPABILITY_UNAVAILABLE', 'Saved workflow route did not pass verification');
    return {
      template_id: templateId, version, parent_version: version === 1 ? null : version - 1, definition_sha256, definition,
      executor: { template_id: PERSONAL_PLAN.template_id, template_version: PERSONAL_PLAN.template_version, execution_digest: PERSONAL_PLAN_DIGEST },
      published: row.published_version === version,
    };
  }

  #latest(owner: string, templateId: string): number {
    const row = this.#db.prepare('SELECT max(version) AS version FROM personal_workflow_route_version WHERE owner=? AND template_id=?')
      .get(owner, templateId);
    return Number(row?.version ?? 0);
  }

  #assertVersion(expected: number, actual: number): void {
    if (expected !== actual) throw new ProductError('REVISION_CONFLICT', 'The workflow route has a newer version', { details: { expected, actual } });
  }

  #command(owner: string, kind: 'save' | 'publish', key: string, request: unknown, work: () => WorkflowRouteVersion): WorkflowRouteVersion {
    if (typeof key !== 'string' || !keyPattern.test(key)) throw new ProductError('INVALID_REQUEST', 'Invalid idempotency key');
    const namespace = `workflow-route:${canonicalDigest(owner)}`;
    const operation = `workflow.route.${kind}`;
    const digest = canonicalDigest(request);
    return this.revisions.atomic(() => {
      const prior = this.#commands.recall(namespace, operation, key);
      if (prior) {
        if (prior.request_digest !== digest) throw new ProductError('IDEMPOTENCY_CONFLICT', 'Workflow route command differs from its original request');
        return JSON.parse(prior.response_json) as WorkflowRouteVersion;
      }
      const response = work();
      this.#commands.record({ projectId: namespace, operationKind: operation, idempotencyKey: key, requestDigest: digest, response });
      return response;
    });
  }
}
