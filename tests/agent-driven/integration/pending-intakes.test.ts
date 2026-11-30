import {it,expect} from 'vitest';
import {createdProjectFixture} from './helpers/created-project-fixture.js';

it('lets the ordinary Agent read the same UI creation decision and create the original project without a UI secret',async()=>{
 const f=await createdProjectFixture();
 try{
  const saved=f.app.creation.forProject(f.projectId)!;
  const brief=structuredClone(saved.brief);brief.topic='待确认的新主题';
  const put=await f.request('/api/agent/v1/intakes',{meta:{idempotency_key:'new-pending',correlation_id:'new-pending'},intake_id:null,base_version:0,brief});
  expect(put.status).toBe(200);const intake=await put.json();
  expect(intake.creation_decision).toBeUndefined();
  const count=f.host.revisions.compose(db=>db.prepare('SELECT count(*) AS n FROM outbox').get()!.n);
  const pending=await f.request('/api/ui/v1/intakes',undefined,true);expect(pending.status).toBe(200);
  const page=await pending.json();expect(page).toMatchObject({format:'narralens.pending-intakes@1',has_more:false});expect(page.intakes.map((i:{intake_id:string})=>i.intake_id)).toEqual([intake.intake_id]);
  expect(f.host.revisions.compose(db=>db.prepare('SELECT count(*) AS n FROM outbox').get()!.n)).toBe(count);
  const confirm=await f.request('/api/agent/v1/intakes/'+intake.intake_id+'/decision',{meta:{idempotency_key:'pending-confirm',correlation_id:'pending-confirm'},intake_version:intake.version,brief_sha256:intake.brief_sha256,choice:'confirm_brief'},true);
  expect(confirm.status).toBe(200);const decision=await confirm.json();
  const observed=await f.request('/api/agent/v1/intakes/'+intake.intake_id);expect(observed.status).toBe(200);
  expect((await observed.json()).creation_decision).toEqual(decision);
  const created=await f.request('/api/agent/v1/projects',{meta:{idempotency_key:'pending-create',correlation_id:'pending-create'},intake_id:intake.intake_id,intake_version:intake.version,decision_id:decision.decision_id});
  expect(created.status).toBe(202);let job=await created.json();
  for(const end=Date.now()+30000;job.state!=='succeeded'&&Date.now()<end;){
   if(['failed','attention','cancelled'].includes(job.state))break;
   await new Promise(r=>setTimeout(r,20));job=await (await f.request(`/api/agent/v1/projects/${job.project_id}/jobs/${job.job_id}`)).json();
  }
  expect(job.state).toBe('succeeded');expect(job.project_id).not.toBe(f.projectId);
  expect((await (await f.request('/api/ui/v1/intakes',undefined,true)).json()).intakes).toEqual([]);
  expect(f.host.revisions.activeCommit(f.projectId)).toEqual(f.commit);
 }finally{await f.close();}
},60000);

it('keeps pending creation titles owner-scoped and rejects driver, cookie-only and unknown query access',async()=>{
 const f=await createdProjectFixture();
 try{
  const brief=structuredClone(f.app.creation.forProject(f.projectId)!.brief);brief.topic='不应泄漏的主题';
  await f.request('/api/agent/v1/intakes',{meta:{idempotency_key:'private-intake',correlation_id:'private-intake'},intake_id:null,base_version:0,brief});
  expect((await f.request('/api/ui/v1/intakes')).status).toBe(403);
  expect((await f.request('/api/ui/v1/intakes?principal_id=owner',undefined,true)).status).toBe(400);
  expect((await fetch(f.host.origin+'/api/ui/v1/intakes',{headers:{Origin:f.host.origin,Cookie:f.app.auth.cookieName+'='+f.ui.token}})).status).toBe(403);
  const other=f.app.auth.issue({principal_id:'other',channel:'trusted_ui',expires_at:Date.now()+60000});
  const page=await fetch(f.host.origin+'/api/ui/v1/intakes',{headers:{Origin:f.host.origin,Cookie:f.app.auth.cookieName+'='+other.token,'X-Narralens-CSRF':other.csrf!}});expect(page.status).toBe(200);expect((await page.json()).intakes).toEqual([]);
 }finally{await f.close();}
},60000);
