import {it,expect} from 'vitest';
import {createdProjectFixture} from './helpers/created-project-fixture.js';
import {CreatedRunFacts} from '../../../src/host/agent-driven/created-run-facts.js';
import {ProductSqliteRepository} from '../../../src/host/agent-driven/product-sqlite-repository.js';
import {creativeInputClosure} from '../../../src/host/creative/creative-closure.js';
import {executionProfile} from '../../../src/host/creative/execution-profile.js';
import {canonicalDigest} from '../../../src/host/creative/digest.js';

it('allows a new creative closure after terminal runs, while live stale runs still refuse it and current rights remain mandatory',async()=>{
 const f=await createdProjectFixture();
 try{
  const repo=new ProductSqliteRepository(f.host.revisions),created=f.app.creation.forProject(f.projectId)!;
  const facts=new CreatedRunFacts({revisions:f.host.revisions,creation:f.app.creation,repository:repo});
  const oldDigest=await repo.transaction(tx=>canonicalDigest(creativeInputClosure(tx,created.request.intake_id,1)));
  const changed=structuredClone(created.brief);changed.concept_summary+=' next editing round';
  const response=await f.request('/api/agent/v1/intakes',{meta:{idempotency_key:'lifecycle-next-input',correlation_id:'lifecycle-next-input'},intake_id:created.request.intake_id,base_version:1,brief:changed});
  const intake=await response.json();expect(response.status,JSON.stringify(intake)).toBe(200);
  const currentDigest=await repo.transaction(tx=>canonicalDigest(creativeInputClosure(tx,created.request.intake_id,intake.version)));
  expect(currentDigest).not.toBe(oldDigest);
  // Real SQLite facts-port component fixture, not a claim of executing video or
  // driving terminal transitions. Seed only the historical run/plan facts it reads.
  const seed=(id:string,state:string,digest:string)=>f.host.revisions.compose(db=>{
   db.prepare("INSERT OR IGNORE INTO cp_a0_template_version(template_id,version,execution_digest,capability_id,capability_version,definition_json,created_at) VALUES('local-short-film',1,?,'clip.prepare','1','{}',?)").run(executionProfile('local-short-film').workflow.execution_digest,'2026-12-05T00:00:00Z');
   db.prepare('INSERT INTO cp_a0_run(project_id,run_id,run_scope_digest,template_id,template_version,current_plan_version,state,scope_json,checkpoint_json,created_at) VALUES(?,?,?,\'local-short-film\',1,1,?,\'{}\',\'{}\',?)').run(f.projectId,id,'a'.repeat(64),state,'2026-12-05T00:00:00Z');
   db.prepare('INSERT INTO cp_a0_plan_version(project_id,run_id,plan_version,run_scope_digest,input_digest,plan_json,created_at) VALUES(?,?,1,?,?,\'{}\',?)').run(f.projectId,id,'a'.repeat(64),digest,'2026-12-05T00:00:00Z');
  });
  for(const state of ['completed','failed','cancelled']){
   seed('history-'+state,state,oldDigest);
   expect((await facts.readProjectFacts(f.projectId)).rights_authorized,state).toBe(true);
  }
  seed('live','running',oldDigest);
  for(const state of ['ready','running','waiting_user','waiting_agent','waiting_resource','blocked','paused','reconciling']){
   f.host.revisions.compose(db=>db.prepare('UPDATE cp_a0_run SET state=? WHERE project_id=? AND run_id=\'live\'').run(state,f.projectId));
   expect((await facts.readProjectFacts(f.projectId)).rights_authorized,state).toBe(false);
  }
  seed('matching-terminal','completed',currentDigest);
  expect((await facts.readProjectFacts(f.projectId)).rights_authorized).toBe(false);
  f.host.revisions.compose(db=>db.prepare('UPDATE cp_a0_run SET state=\'cancelled\' WHERE project_id=? AND run_id=\'live\'').run(f.projectId));
  seed('live-current','ready',currentDigest);
  expect((await facts.readProjectFacts(f.projectId)).rights_authorized).toBe(true);
  // A terminal-only history must still refuse declared rights when no inventory authority was supplied.
  const unproven=structuredClone(changed);const id='asset_unproven';unproven.local_asset_ids=[id];
  unproven.content_brief.material_strategy.asset_ids=[id];unproven.content_brief.material_strategy.rights_refs=[{id:'rights_unproven',version:1,sha256:'e'.repeat(64)}];
  const next=await f.request('/api/agent/v1/intakes',{meta:{idempotency_key:'lifecycle-unproven',correlation_id:'lifecycle-unproven'},intake_id:created.request.intake_id,base_version:intake.version,brief:unproven});
  expect(next.status,JSON.stringify(await next.json())).toBe(200);
  f.host.revisions.compose(db=>db.prepare('UPDATE cp_a0_run SET state=\'completed\' WHERE project_id=? AND run_id=\'live-current\'').run(f.projectId));
  expect((await facts.readProjectFacts(f.projectId)).rights_authorized).toBe(false);
  expect(f.host.revisions.activeCommit(f.projectId)!.snapshot_id).toBe(f.commit.snapshot_id);
 }finally{await f.close();}
},120000);
