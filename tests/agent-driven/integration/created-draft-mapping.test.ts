import { expect, it } from 'vitest';
import { preparedDraftFixture, waitForCompletedDraft } from './helpers/created-draft-fixture.js';
import { CreatedPreparedSourceStore } from '../../../src/host/agent-driven/created-prepared-source-store.js';
import { canonicalDigest } from '../../../src/host/creative/digest.js';

it('publishes the discoverable immutable mapping with the real SOURCE_ONLY settlement', async () => {
  const f = await preparedDraftFixture();
  try {
    const store = new CreatedPreparedSourceStore(f.host.revisions);
    expect(store.byJob(f.task.job_id)).toBeUndefined();
    f.worker.start(); const done = await waitForCompletedDraft(f);
    expect(store.byJob(f.task.job_id)).toMatchObject({ project_id: f.projectId, job_id: f.task.job_id,
      fact_digest: canonicalDigest(done.fact), stage_root: done.root,
      frame_count: 90, fps_numerator: 30, fps_denominator: 1, execution: f.task.request.execution });
    expect(f.host.revisions.activeCommit(f.projectId)).toEqual(f.commit);
    expect(f.tasks.receipt(f.task.job_id, 'owner').result_ref).toBeNull(); // no invented review/approval
  } finally { await f.close(); }
}, 120000);

it('rolls back mapping and waiting-user checkpoint when final Job settlement fails', async () => {
  const f = await preparedDraftFixture();
  try {
    f.host.revisions.compose(db => db.exec(`CREATE TEMP TRIGGER fail_personal_settlement
      BEFORE UPDATE OF state ON job WHEN NEW.job_id='${f.task.job_id}' AND NEW.state='succeeded'
      BEGIN SELECT RAISE(ABORT,'INJECTED_SETTLEMENT_FAILURE'); END;`));
    f.worker.start(); const end = Date.now() + 30000;
    while (f.host.revisions.readJob(f.task.job_id)?.state !== 'failed' && Date.now() < end)
      await new Promise<void>(resolve => setTimeout(resolve, 20));
    expect(f.host.revisions.readJob(f.task.job_id)?.state).toBe('failed');
    expect(new CreatedPreparedSourceStore(f.host.revisions).byJob(f.task.job_id)).toBeUndefined();
    const run = await f.repo.transaction(tx => tx.get('run', { project_id: f.projectId, run_id: f.run.run_id }));
    expect(run?.checkpoint_json.attempts[0]?.state).toBe('failed');
    expect(f.host.revisions.activeCommit(f.projectId)).toEqual(f.commit);
  } finally { await f.close(); }
}, 120000);
