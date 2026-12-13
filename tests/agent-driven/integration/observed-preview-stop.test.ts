import {describe,it,expect} from 'vitest';
import {RevisionStore} from '../../../src/host/projects/revision-store.js';
import {verifyObservedStop,reconcileObservedPreview} from '../../../tools/reconcile-observed-preview-stop.js';
const root='/private/runtime';
const proof={sha256:'hash',host_started_at:0,stopped_at:50};
const events=()=>[{time:1,event:'preflight',cache:root+'/projects-tasks'},{time:2,event:'resource_stop',reasons:['WSL_MEMORY_RESERVE']},{time:3,event:'reaped_adopted',pids:[123]},{time:4,event:'cleanup',remaining_owned:[]},{time:5,event:'finished',resource_stop:['WSL_MEMORY_RESERVE']}];
function fixture(){const s=new RevisionStore();const db=s.compose(db=>db);db.exec(`
 CREATE TABLE created_preview_input(job_id TEXT,prepared_source_id TEXT);
 CREATE TABLE created_prepared_source(prepared_source_id TEXT,project_id TEXT,job_id TEXT,execution_json TEXT);
 CREATE TABLE created_preview_receipt(prepared_source_id TEXT);
 CREATE TABLE created_prepared_source_package(prepared_source_id TEXT);
 CREATE TABLE cp_a0_run(project_id TEXT,run_id TEXT,state TEXT);
 CREATE TABLE impact(reference_id TEXT);
 INSERT INTO created_preview_input VALUES('preview','source');
 INSERT INTO created_prepared_source VALUES('source','project','parent','{"run_id":"run"}');
 INSERT INTO cp_a0_run VALUES('project','run','running');
 INSERT INTO job(job_id,project_id,kind,payload_digest,state,lease_owner,lease_expires_at,attempt,max_attempts,created_at,updated_at,terminal_reason) VALUES
 ('preview','project','render','digest','running','preview_worker_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',100,1,3,'before','1970-01-01T00:00:00.010Z',''),
 ('parent','project','render','digest','succeeded',NULL,NULL,1,3,'before','before','SOURCE_ONLY');`);return {s,db};}
describe('explicit observed-stop reconciliation',()=>{
 it('accepts a clean, observed resource stop, not a live process',()=>{expect(verifyObservedStop(events(),root,123,new Date(0).toISOString(),()=>true)).toMatchObject({reasons:['WSL_MEMORY_RESERVE'],host_started_at:0,stopped_at:2000});expect(()=>verifyObservedStop(events(),root,123,new Date(0).toISOString(),()=>false)).toThrow('ABSENT');});
 it('refuses missing cleanup, unrelated host and normal exit proof',()=>{for(const e of [events().filter(e=>e.event!=='cleanup'),events().filter(e=>e.event!=='resource_stop'),events().map(e=>e.event==='finished'?{...e,resource_stop:[]}:e)])expect(()=>verifyObservedStop(e,root,123,new Date(0).toISOString(),()=>true)).toThrow();expect(()=>verifyObservedStop(events(),root,456,new Date(0).toISOString(),()=>true)).toThrow();});
 it('dry run changes no job, apply preserves attempts/input/other business rows',()=>{const {s,db}=fixture();try{const parent=JSON.stringify(db.prepare("SELECT * FROM job WHERE job_id='parent'").get());reconcileObservedPreview(s,'preview',proof,false,new Date(1000));expect(db.prepare("SELECT state FROM job WHERE job_id='preview'").get()?.state).toBe('running');reconcileObservedPreview(s,'preview',proof,true,new Date(1000));expect(db.prepare("SELECT state,attempt,lease_owner FROM job WHERE job_id='preview'").get()).toEqual({state:'queued',attempt:1,lease_owner:null});expect(JSON.stringify(db.prepare("SELECT * FROM job WHERE job_id='parent'").get())).toBe(parent);expect(db.prepare('SELECT state FROM cp_a0_run').get()?.state).toBe('running');expect(db.prepare('SELECT COUNT(*) n FROM job_event').get()?.n).toBe(1);expect(()=>reconcileObservedPreview(s,'preview',proof,true,new Date(1000))).toThrow();}finally{s.close();}});
 for(const change of ["UPDATE job SET updated_at='1969-12-31T23:59:59.999Z' WHERE job_id='preview'","UPDATE job SET lease_expires_at=40 WHERE job_id='preview'","UPDATE job SET updated_at='1970-01-01T00:00:00.060Z' WHERE job_id='preview'","UPDATE job SET state='attention' WHERE job_id='preview'","UPDATE job SET state='succeeded' WHERE job_id='preview'","UPDATE job SET lease_expires_at=2000 WHERE job_id='preview'","UPDATE job SET attempt=3 WHERE job_id='preview'","INSERT INTO created_preview_receipt VALUES('source')","INSERT INTO created_prepared_source_package VALUES('source')","INSERT INTO impact VALUES('source')","UPDATE cp_a0_run SET state='cancelled'","UPDATE job SET terminal_reason='OTHER' WHERE job_id='parent'"]){it('refuses '+change,()=>{const {s,db}=fixture();try{db.exec(change);expect(()=>reconcileObservedPreview(s,'preview',proof,true,new Date(1000))).toThrow();expect(db.prepare('SELECT COUNT(*) n FROM job_event').get()?.n).toBe(0);}finally{s.close();}});}
 it('CAS rejects a different observed attempt/expiry',()=>{const {s}=fixture();try{expect(s.requeueExpiredObservedLease('preview','preview_worker_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',2,100,new Date(1000))).toBe(false);expect(s.requeueExpiredObservedLease('preview','preview_worker_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',1,101,new Date(1000))).toBe(false);}finally{s.close();}});
});
