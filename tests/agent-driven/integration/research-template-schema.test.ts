import {it,expect} from 'vitest';
import {mkdtempSync,rmSync,readdirSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {RevisionStore} from '../../../src/host/projects/revision-store.js';
import {applyAgentSchema,enablePersonalTemplateSchema,enableResearchTemplateSchema} from '../../../src/host/agent-driven/agent-schema.js';
import {migrateResearchSchema} from '../../../src/host/agent-driven/research-template-schema.js';
import {executionProfile} from '../../../src/host/creative/execution-profile.js';
const ancestors=(s:RevisionStore)=>s.compose(db=>({base:db.prepare('SELECT * FROM agent_driven_schema_receipt').all(),personal:db.prepare('SELECT * FROM personal_template_schema_receipt').all()}));
function insert(s:RevisionStore,name:string,digest=executionProfile(name).workflow.execution_digest){s.compose(db=>db.prepare('INSERT INTO cp_a0_template_version VALUES(?,?,?,?,?,?,?,?)').run(name,1,null,digest,'clip.prepare','1',JSON.stringify(executionProfile(name).workflow),'2026-12-02'));}
it('migrates base through personal to research, preserves every old row/receipt, pairs template/digest CHECK and reopens',()=>{
 const dir=mkdtempSync(join(tmpdir(),'narralens-research-schema-')),path=join(dir,'host.sqlite');let s=new RevisionStore(path);
 try{
  s.compose(db=>applyAgentSchema(db));insert(s,'local-short-film');s.compose(db=>enablePersonalTemplateSchema(db,path));insert(s,'personal-short-film');
  const prior=ancestors(s),rows=s.compose(db=>db.prepare('SELECT * FROM cp_a0_template_version ORDER BY template_id').all());
  expect(()=>insert(s,'personal-research-film')).toThrow(/CHECK/);
  s.compose(db=>enableResearchTemplateSchema(db,path));expect(ancestors(s)).toEqual(prior);
  expect(s.compose(db=>db.prepare('SELECT * FROM cp_a0_template_version ORDER BY template_id').all())).toEqual(rows);
  insert(s,'personal-research-film');
  s.compose(db=>{expect(()=>db.prepare('INSERT INTO cp_a0_template_version VALUES(?,?,?,?,?,?,?,?)').run('other',1,null,'a'.repeat(64),'clip.prepare','1','{}','now')).toThrow(/CHECK/);});
  expect(s.compose(db=>db.prepare('PRAGMA foreign_keys').get()?.foreign_keys)).toBe(1);
  const receipt=s.compose(db=>db.prepare('SELECT * FROM research_template_schema_receipt').get())!;
  expect(createHash('sha256').update(readFileSync(String(receipt.backup_path))).digest('hex')).toBe(receipt.backup_sha256);
  expect(readdirSync(dir).filter(n=>n.includes('.pre-research-v1-'))).toHaveLength(1);
  s.close();s=new RevisionStore(path);expect(()=>s.compose(db=>applyAgentSchema(db))).not.toThrow();
  s.compose(db=>enableResearchTemplateSchema(db,path));s.compose(db=>enablePersonalTemplateSchema(db,path));expect(ancestors(s)).toEqual(prior);
  expect(readdirSync(dir).filter(n=>n.includes('.pre-research-v1-'))).toHaveLength(1);
 }finally{s.close();rmSync(dir,{recursive:true,force:true});}
});
it('rolls back corruption after copy with old data, both ancestor receipts and FK enforcement intact, then retries successfully',()=>{
 const s=new RevisionStore();
 try{
  s.compose(db=>enablePersonalTemplateSchema(db,':memory:'));insert(s,'personal-short-film');const before=ancestors(s),rows=s.compose(db=>db.prepare('SELECT * FROM cp_a0_template_version').all());
  expect(()=>s.compose(db=>enableResearchTemplateSchema(db,':memory:',{afterCopy:()=>{db.exec("UPDATE research_template_version_next SET created_at='corrupt'");}}))).toThrow(/COPY_MISMATCH/);
  expect(ancestors(s)).toEqual(before);expect(s.compose(db=>db.prepare('SELECT * FROM cp_a0_template_version').all())).toEqual(rows);
  expect(s.compose(db=>db.prepare("SELECT count(*) AS n FROM sqlite_schema WHERE name LIKE 'research_template%'").get()?.n)).toBe(0);
  expect(s.compose(db=>db.prepare('PRAGMA foreign_keys').get()?.foreign_keys)).toBe(1);
  expect(()=>s.compose(db=>applyAgentSchema(db))).not.toThrow();expect(()=>insert(s,'personal-research-film')).toThrow(/CHECK/);
  s.compose(db=>enableResearchTemplateSchema(db,':memory:'));insert(s,'personal-research-film');
 }finally{s.close();}
});
it('rejects both parent and target schema/receipt drift rather than treating a new marker as proof',()=>{
 for(const mutate of ["DROP TRIGGER cp_a0_template_version_update","DROP TRIGGER research_template_schema_receipt_no_update; UPDATE research_template_schema_receipt SET ancestor_sha256='bad';"]){
  const s=new RevisionStore();try{s.compose(db=>enableResearchTemplateSchema(db,':memory:'));s.compose(db=>db.exec(mutate));expect(()=>s.compose(db=>applyAgentSchema(db))).toThrow();}finally{s.close();}
 }
 const s=new RevisionStore();try{s.compose(db=>enablePersonalTemplateSchema(db,':memory:'));s.compose(db=>db.exec('DROP TRIGGER cp_a0_template_version_update'));expect(()=>s.compose(db=>enableResearchTemplateSchema(db,':memory:'))).toThrow();}finally{s.close();}
});
it('keeps original ancestor receipts immutable and refuses a crossed profile digest',()=>{
 const s=new RevisionStore();try{
  s.compose(db=>enableResearchTemplateSchema(db,':memory:'));
  for(const table of ['agent_driven_schema_receipt','personal_template_schema_receipt','research_template_schema_receipt']){
   // The original base row is protected by schema checks at open, not a newly invented trigger.
   if(table==='agent_driven_schema_receipt')continue;
   expect(()=>s.compose(db=>db.exec(`DELETE FROM ${table}`))).toThrow(/IMMUTABLE/);
  }
  expect(()=>insert(s,'personal-research-film',executionProfile('personal-short-film').workflow.execution_digest)).toThrow(/CHECK/);
 }finally{s.close();}
});
it('rejects direct nested migration before changing an existing transaction or FK state',()=>{
 const s=new RevisionStore();try{
  s.compose(db=>enablePersonalTemplateSchema(db,':memory:'));
  s.compose(db=>{
   db.exec('PRAGMA foreign_keys=OFF; BEGIN IMMEDIATE');
   try{expect(()=>migrateResearchSchema(db,':memory:','not-used','not-used')).toThrow(/INSIDE_TRANSACTION/);expect(db.isTransaction).toBe(true);expect(db.prepare('PRAGMA foreign_keys').get()?.foreign_keys).toBe(0);}
   finally{db.exec('ROLLBACK; PRAGMA foreign_keys=ON');}
  });
 }finally{s.close();}
});
