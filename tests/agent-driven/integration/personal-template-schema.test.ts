import { expect,it } from 'vitest';
import { mkdtempSync,rmSync,readFileSync,existsSync,readdirSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createHash } from 'node:crypto';
import { RevisionStore } from '../../../src/host/projects/revision-store.js';
import { applyAgentSchema,enablePersonalTemplateSchema,AgentSchemaError } from '../../../src/host/agent-driven/agent-schema.js';
import { executionProfile,PERSONAL_PLAN_DIGEST } from '../../../src/host/creative/execution-profile.js';
const columns='template_id,version,parent_version,execution_digest,capability_id,capability_version,definition_json,created_at';
function insert(store:RevisionStore,name:string,digest=executionProfile(name).workflow.execution_digest){
 store.compose(db=>db.prepare('INSERT INTO cp_a0_template_version('+columns+') VALUES(?,1,NULL,?,\'clip.prepare\',\'1\',?,\'before\')')
  .run(name,digest,JSON.stringify(executionProfile(name).workflow)));
}
it('migrates the actual frozen SQLite CHECK without changing legacy rows/receipt and retains a verifiable backup',()=>{
 const dir=mkdtempSync(join(tmpdir(),'personal-schema-')),path=join(dir,'host.sqlite');let store=new RevisionStore(path);
 try{
  const old=store.compose(db=>applyAgentSchema(db));insert(store,'local-short-film');
  store.compose(db=>{db.prepare('INSERT INTO cp_a0_template_head VALUES(?,1,1)').run('local-short-film');
   db.prepare('INSERT INTO project_state(project_id,revision,updated_at) VALUES(?,7,?)').run('legacy','before');
   db.prepare("INSERT INTO cp_a0_run VALUES(?,?,?,'local-short-film',1,1,'paused','{}','{}','before')").run('legacy','legacy-run','a'.repeat(64));});
  const before=store.compose(db=>({templates:db.prepare('SELECT * FROM cp_a0_template_version').all(),heads:db.prepare('SELECT * FROM cp_a0_template_head').all(),runs:db.prepare('SELECT * FROM cp_a0_run').all(),projects:db.prepare('SELECT * FROM project_state').all()}));
  expect(()=>insert(store,'personal-short-film')).toThrow(/CHECK/);
  store.compose(db=>enablePersonalTemplateSchema(db,path));
  expect(store.compose(db=>({templates:db.prepare('SELECT * FROM cp_a0_template_version').all(),heads:db.prepare('SELECT * FROM cp_a0_template_head').all(),runs:db.prepare('SELECT * FROM cp_a0_run').all(),projects:db.prepare('SELECT * FROM project_state').all()}))).toEqual(before);
  expect(store.compose(db=>db.prepare("SELECT schema_fingerprint FROM agent_driven_schema_receipt").get()?.schema_fingerprint)).toBe(old.schema_fingerprint);
  expect(()=>insert(store,'personal-short-film',executionProfile('local-short-film').workflow.execution_digest)).toThrow(/CHECK/);
  insert(store,'personal-short-film');
  expect(store.compose(db=>db.prepare('PRAGMA foreign_key_check').all())).toEqual([]);
  const receipt=store.compose(db=>db.prepare('SELECT * FROM personal_template_schema_receipt').get())!;
  expect(existsSync(String(receipt.backup_path))).toBe(true);
  expect(createHash('sha256').update(readFileSync(String(receipt.backup_path))).digest('hex')).toBe(receipt.backup_sha256);
  expect(()=>store.compose(db=>db.exec("UPDATE personal_template_schema_receipt SET from_fingerprint='forged'"))).toThrow(/IMMUTABLE/);
  store.close();store=new RevisionStore(path);
  expect(()=>store.compose(db=>applyAgentSchema(db))).not.toThrow();
  store.compose(db=>enablePersonalTemplateSchema(db,path));
  expect(readdirSync(dir).filter(p=>p.includes('.pre-personal-v1-'))).toHaveLength(1);
  expect(store.compose(db=>db.prepare("SELECT execution_digest FROM cp_a0_template_version WHERE template_id='personal-short-film'").get()?.execution_digest)).toBe(PERSONAL_PLAN_DIGEST);
  expect(store.compose(db=>db.prepare('PRAGMA foreign_keys').get()?.foreign_keys)).toBe(1);
 }finally{store.close();rmSync(dir,{recursive:true,force:true});}
});
it('rolls back a failed or corrupted copy, retains the legacy constraints and restores foreign-key enforcement',()=>{
 const store=new RevisionStore();
 try{
  const base=store.compose(db=>applyAgentSchema(db));insert(store,'local-short-film');
  const before=store.compose(db=>db.prepare('SELECT * FROM cp_a0_template_version').all());
  expect(()=>store.compose(db=>enablePersonalTemplateSchema(db,':memory:',{afterCopy:()=>{db.exec("UPDATE personal_template_version_next SET created_at='corrupt'");}}))).toThrow(/COPY_MISMATCH/);
  expect(store.compose(db=>db.prepare('SELECT * FROM cp_a0_template_version').all())).toEqual(before);
  expect(store.compose(db=>db.prepare('PRAGMA foreign_keys').get()?.foreign_keys)).toBe(1);
  expect(store.compose(db=>applyAgentSchema(db))).toEqual(base);
  expect(()=>insert(store,'personal-short-film')).toThrow(/CHECK/);
 }finally{store.close();}
});
it('refuses target schema drift even when a migration receipt is present',()=>{
 const store=new RevisionStore();
 try{
  store.compose(db=>enablePersonalTemplateSchema(db,':memory:'));
  store.compose(db=>db.exec('DROP TRIGGER cp_a0_template_version_update'));
  expect(()=>store.compose(db=>applyAgentSchema(db))).toThrow(AgentSchemaError);
 }finally{store.close();}
});
