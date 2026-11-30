import type { CreatedTaskApplicationProcessor } from './created-task-application.js';
import type { CreatedDraftTaskProcessor } from './created-draft-processor.js';
import type { CreatedRenderProcessor } from './created-render-processor.js';
/** Two actual executors over the existing scheduler/store. The preparation proof
 * and render proof remain distinct; no prepared fact is accepted as a delivery. */
export function createdMediaProcessor(draft:CreatedDraftTaskProcessor,render:CreatedRenderProcessor):CreatedTaskApplicationProcessor{
 return {
  execute:(task,lease,signal)=>(task.request.kind==='assemble_draft'?draft:render).execute(task,lease,signal),
  failed:(task,lease,error)=>(task.request.kind==='assemble_draft'?draft:render).failed(task,lease,error),
  // The original reaper handles SOURCE_ONLY retries and explicitly quarantines
  // render loss. Run it once, never let two recoverers race the same original Job.
  recover:()=>draft.recover(),
  assertPrepared:(rows,context)=>draft.assertPrepared(rows,context),
  assertRendered:render.assertRendered,
  close:async()=>{render.close();await draft.close();},
 };
}
