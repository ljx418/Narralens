import {it,expect,vi} from 'vitest';
import {mkdtempSync,rmSync} from 'node:fs';import {tmpdir} from 'node:os';import {join} from 'node:path';
import {RevisionStore} from '../../../src/host/projects/revision-store.js';
import {enableResearchTemplateSchema} from '../../../src/host/agent-driven/agent-schema.js';
import {executionProfile} from '../../../src/host/creative/execution-profile.js';
import {CreatedPreviewWorker} from '../../../src/host/agent-driven/created-preview-worker.js';
import {PersistentJobStore} from '../../../src/host/persistent-job-store.js';
/** Actual SQLite queue/worker, synthetic pre-existing persisted inputs; no media or approval claim.
 * Both a SOURCE_ONLY parent with no preview and an already queued preview survive reopening
 * with the research feature off without creating/leasing work or touching the renderer. */
it('does not enqueue or resume persisted research previews when disabled, even with a running Run',async()=>{
 const root=mkdtempSync(join(tmpdir(),'research-preview-off-'));const revisions=new RevisionStore(join(root,'host.sqlite'));
 let worker:CreatedPreviewWorker|undefined;
 try{
  revisions.compose(db=>{
   enableResearchTemplateSchema(db,join(root,'host.sqlite'));
   const p=executionProfile('personal-research-film');
   db.prepare('INSERT INTO cp_a0_template_version VALUES(?,?,?,?,?,?,?,?)').run(p.workflow.template_id,1,null,p.workflow.execution_digest,'clip.prepare','1',JSON.stringify(p.workflow),'now');
   db.prepare('INSERT INTO project_state(project_id,revision,updated_at) VALUES(?,?,?)').run('project-1',1,'now');
   db.prepare('INSERT INTO cp_a0_run VALUES(?,?,?,?,?,?,?,?,?,?)').run('project-1','run-1','a'.repeat(64),'personal-research-film',1,1,'running','{}','{}','now');
  });
  const jobs=new PersistentJobStore(revisions);const acquire=vi.spyOn(jobs,'acquireLease'),readTask=vi.fn(()=>{throw Error('Disabled worker must not read/encode a task');});
  const mapping=(id:string)=>({prepared_source_id:id,project_id:'project-1',job_id:id+'-parent',execution:{run_id:'run-1',step_id:'first_chapter'}});
  worker=new CreatedPreviewWorker({revisions,jobs,researchEnabled:false,creation:{ownerOf:()=> 'owner'},source:{prepared:{read:mapping}},tasks:{read:readTask},verifier:{},workflow:{},upstreamRoot:root,workspaceRoot:join(root,'workspace'),objectRoot:join(root,'objects'),protectedRoots:[],width:320,height:180} as unknown as ConstructorParameters<typeof CreatedPreviewWorker>[0]);
  const now=new Date().toISOString();
  for(const id of ['not-enqueued','already-queued']){
   revisions.createJobRow({job_id:id+'-parent',project_id:'project-1',kind:'render',payload_digest:'a'.repeat(64),state:'succeeded',lease_owner:null,lease_expires_at:null,attempt:1,max_attempts:3,cost_status:'unknown',created_at:now,updated_at:now});
   revisions.compose(db=>db.prepare("UPDATE job SET terminal_reason='SOURCE_ONLY' WHERE job_id=?").run(id+'-parent'));
   revisions.compose(db=>db.prepare('INSERT INTO created_prepared_source VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)').run(id,id,'project-1',id+'-parent','a'.repeat(64),'b'.repeat(64),JSON.stringify(mapping(id).execution),1,'a'.repeat(64),'a'.repeat(64),'a'.repeat(64),30,30,1,'film.html',root,'[]','[]',now));
  }
  revisions.createJobRow({job_id:'queued-preview',project_id:'project-1',kind:'render',payload_digest:'a'.repeat(64),state:'queued',lease_owner:null,lease_expires_at:null,attempt:0,max_attempts:3,cost_status:'unknown',created_at:now,updated_at:now});
  revisions.compose(db=>db.prepare('INSERT INTO created_preview_input VALUES(?,?,?)').run('already-queued','queued-preview','owner'));
  const before=revisions.compose(db=>db.prepare('SELECT * FROM job ORDER BY job_id').all());
  await worker.recoverBeforeGeneric();worker.drain();await new Promise(resolve=>setImmediate(resolve));worker.drain();
  expect(worker.ready()).toBe(true);expect(acquire).not.toHaveBeenCalled();expect(readTask).not.toHaveBeenCalled();
  expect(revisions.compose(db=>db.prepare('SELECT * FROM job ORDER BY job_id').all())).toEqual(before);
  expect(revisions.compose(db=>db.prepare('SELECT count(*) AS n FROM created_preview_input').get()?.n)).toBe(1);
 }finally{await worker?.close();revisions.close();rmSync(root,{recursive:true,force:true});}
});
