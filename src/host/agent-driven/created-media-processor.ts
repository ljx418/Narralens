import type { CreatedTaskApplicationProcessor } from './created-task-application.js';
import type { CreatedDraftTaskProcessor } from './created-draft-processor.js';
import type { CreatedRenderProcessor } from './created-render-processor.js';
import type { CreatedCoverCandidateProcessor } from '../media/project-cover-candidate-producer.js';
import type { TaskReservation } from './created-task-store.js';
import { isCoverCandidateProduction } from '../media/project-cover-production.js';

/** Three actual executors over the existing scheduler/store. The preparation proof
 * and render proof remain distinct; no prepared fact is accepted as a delivery.
 *
 * The THIRD executor is the cover candidate production. It is not a new queue and not
 * a new kind: it is the cover branch of the ordinary chain, and the discriminator is
 * the request itself — the cover stage of a task that carries NO frozen cover. A task
 * that carries a frozen cover is the packaging of an already accepted cover and stays
 * the ordinary draft preparation. */
export function createdMediaProcessor(
  draft: CreatedDraftTaskProcessor,
  render: CreatedRenderProcessor,
  cover: CreatedCoverCandidateProcessor,
): CreatedTaskApplicationProcessor {
  const of = (task: TaskReservation) =>
    isCoverCandidateProduction(task.request)
      ? cover
      : task.request.kind === 'assemble_draft'
        ? draft
        : render;
  return {
    execute: (task, lease, signal) => of(task).execute(task, lease, signal),
    failed: (task, lease, error) => of(task).failed(task, lease, error),
    // The original reaper handles SOURCE_ONLY retries and explicitly quarantines
    // render loss. Run it once, never let two recoverers race the same original Job.
    // It also reaps the cover tasks: the dedicated reaper of the task store owns
    // EVERY created task.
    recover: () => draft.recover(),
    assertPrepared: (rows, context) =>
      isCoverCandidateProduction(context.task.request)
        ? cover.assertPrepared(rows, context)
        : draft.assertPrepared(rows, context),
    assertRendered: render.assertRendered,
    close: async () => {
      render.close();
      await draft.close();
    },
  };
}
