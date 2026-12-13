import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import { WorkflowTemplateStore } from '../../../src/host/creative/workflow-template-store.js';
import { createTrustedCallerContext } from '../../../src/host/creative/trusted-context.js';
import { RevisionStore } from '../../../src/host/projects/revision-store.js';

const owner = createTrustedCallerContext({ principal_id: 'owner', channel: 'authenticated', source: 'driver_relay', session_ref: 'agent' });
const workbench = createTrustedCallerContext({ principal_id: 'owner', channel: 'trusted_ui', source: 'trusted_ui', session_ref: 'ui' });
const stranger = createTrustedCallerContext({ principal_id: 'other', channel: 'trusted_ui', source: 'trusted_ui', session_ref: 'other-ui' });
const definition = {
  title: '比较证据', narrative: 'evidence_first', chart_accent: 'amber',
  nodes: [
    { id: 'definition', after: [], capabilities: [] },
    { id: 'sample', after: ['definition'], capabilities: ['clip.prepare', 'snapshot.render'] },
    { id: 'delivery', after: ['sample'], capabilities: ['qc.inspect', 'delivery.package'] },
  ],
};
const create = { template_id: null, expected_version: 0, definition, idempotency_key: 'create' };

test('keeps both published versions and their parameters on the same database across reopen', () => {
  const dir = mkdtempSync(join(tmpdir(), 'narralens-workflow-route-'));
  const path = join(dir, 'host.sqlite');
  let revisions = new RevisionStore(path);
  try {
    let store = new WorkflowTemplateStore(revisions);
    const v1 = store.save(owner, create);
    const publication = { template_id: v1.template_id, expected_version: 1, definition_sha256: v1.definition_sha256, idempotency_key: 'publish-1' };
    expect(store.publish(workbench, publication)).toEqual({ ...v1, published: true });
    const v2 = store.save(owner, { ...create, template_id: v1.template_id, expected_version: 1,
      definition: { ...definition, chart_accent: 'teal' }, idempotency_key: 'revise' });
    expect(v2.parent_version).toBe(1);
    expect(v2.definition_sha256).not.toBe(v1.definition_sha256);
    store.publish(workbench, { ...publication, expected_version: 2, definition_sha256: v2.definition_sha256, idempotency_key: 'publish-2' });

    revisions.close();
    revisions = new RevisionStore(path);
    store = new WorkflowTemplateStore(revisions);
    expect(store.read(owner, v1.template_id, 1)).toEqual({ ...v1, published: true });
    expect(store.read(owner, v1.template_id, 2)).toEqual({ ...v2, published: true });
    expect(store.publish(workbench, publication)).toEqual({ ...v1, published: true });
    expect(() => store.read(stranger, v1.template_id, 1)).toThrow(expect.objectContaining({ code: 'NOT_FOUND' }));
    expect(() => revisions.compose(db => db.exec('UPDATE personal_workflow_route_version SET version=version')))
      .toThrow('IMMUTABLE_WORKFLOW_ROUTE_VERSION');
    expect(() => revisions.compose(db => db.exec('DELETE FROM personal_workflow_route_publication')))
      .toThrow('IMMUTABLE_WORKFLOW_ROUTE_PUBLICATION');
    expect(revisions.compose(db => db.prepare('SELECT count(*) AS n FROM job').get()?.n)).toBe(0);
  } finally {
    revisions.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test('rejects mis-scoped publish and stale version without overwriting a route', () => {
  const revisions = new RevisionStore();
  try {
    const store = new WorkflowTemplateStore(revisions);
    const draft = store.save(owner, create);
    expect(store.save(owner, create)).toEqual(draft);
    expect(() => store.save(owner, { ...create, definition: { ...definition, chart_accent: 'teal' } }))
      .toThrow(expect.objectContaining({ code: 'IDEMPOTENCY_CONFLICT' }));
    const publication = { template_id: draft.template_id, expected_version: 1, definition_sha256: draft.definition_sha256, idempotency_key: 'publish' };
    expect(() => store.publish(owner, publication)).toThrow(expect.objectContaining({ code: 'APPROVAL_REQUIRED' }));
    expect(() => store.publish(workbench, { ...publication, definition_sha256: 'f'.repeat(64) }))
      .toThrow(expect.objectContaining({ code: 'REVIEW_STALE' }));
    const change = { ...create, template_id: draft.template_id, expected_version: 1, idempotency_key: 'revise' };
    store.save(owner, change);
    expect(() => store.save(owner, { ...change, idempotency_key: 'late' }))
      .toThrow(expect.objectContaining({ code: 'REVISION_CONFLICT' }));
    expect(() => store.publish(workbench, publication)).toThrow(expect.objectContaining({ code: 'REVISION_CONFLICT' }));
    expect(store.read(owner, draft.template_id, 1).published).toBe(false);
  } finally {
    revisions.close();
  }
});
