import { readFile } from 'node:fs/promises';
import { it, expect } from 'vitest';
import { createdProjectFixture } from './helpers/created-project-fixture.js';
import type { ApplyChange, PrepareChange } from '../../../src/contracts/agent-driven-types.js';

it('dispatches both production source-change routes to real authorities without fabricating missing sources or approval', async () => {
  const f = await createdProjectFixture({ localInputs: true });
  try {
    const vectors = JSON.parse(await readFile('docs/agent-driven-v1/cp-a0/contract-vectors.json', 'utf8')) as { vectors: { id: string; value: unknown }[] };
    const prepare = structuredClone(vectors.vectors.find(v => v.id === 'definition:PrepareChange:valid')!.value) as PrepareChange;
    Object.assign(prepare, { project_id: f.projectId, base_revision: f.commit.revision, source_digest: f.commit.source_digest,
      materialization_id: 'ps_missing', selection_version: 0 });
    const before = f.host.revisions.projectTransactions(f.projectId);
    const prepared = await f.request('/api/agent/v1/projects/' + f.projectId + '/changes', prepare);
    expect(prepared.status).toBe(404); // was 503: the production authority is now reached
    const apply = structuredClone(vectors.vectors.find(v => v.id === 'definition:ApplyChange:valid')!.value) as ApplyChange;
    Object.assign(apply, { project_id: f.projectId, base_revision: f.commit.revision, source_digest: f.commit.source_digest,
      impact_id: 'imp_missing', approval_id: 'approval_missing' });
    const applied = await f.request('/api/agent/v1/projects/' + f.projectId + '/apply', apply);
    expect(applied.status).toBe(404);
    expect(f.host.revisions.projectTransactions(f.projectId)).toEqual(before);
    expect(f.host.revisions.activeCommit(f.projectId)).toEqual(f.commit);
    expect(await readFile(f.authorRoot + '/film.html')).toEqual(f.authorBytes);
    expect(f.host.revisions.compose(db => Number(db.prepare('SELECT count(*) AS n FROM created_prepared_source').get()?.n))).toBe(0);
    expect(f.host.revisions.compose(db => Number(db.prepare('SELECT count(*) AS n FROM created_adoption_fact').get()?.n))).toBe(0);
  } finally { await f.close(); }
}, 60000);
