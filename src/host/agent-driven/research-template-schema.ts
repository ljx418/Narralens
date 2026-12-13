import type {DatabaseSync} from 'node:sqlite';
import {RevisionStore} from '../projects/revision-store.js';
import {createHash} from 'node:crypto';
import {matchesFrozenAgentSchema,matchesFrozenSchemaNamespace} from './agent-schema-definition.js';
import {sealBackup,verifySealedBackup} from '../projects/sealed-backup-authority.js';
import {personalSchemaSql,migratePersonalSchema,verifyPersonalSchema,agentSchemaFingerprint,PERSONAL_TEMPLATE_RECEIPT_DDL} from './personal-template-schema.js';
import {RESEARCH_PLAN_DIGEST} from '../creative/execution-profile.js';
const hash=(s:string|Uint8Array)=>createHash('sha256').update(s).digest('hex');
const RECEIPT=`CREATE TABLE research_template_schema_receipt(
 id TEXT PRIMARY KEY CHECK(id='personal-research-film@1'),from_fingerprint TEXT NOT NULL,
 to_fingerprint TEXT NOT NULL,target_schema_sha256 TEXT NOT NULL,ancestor_sha256 TEXT NOT NULL,
 backup_path TEXT NOT NULL,backup_sha256 TEXT NOT NULL);
 CREATE TRIGGER research_template_schema_receipt_no_update BEFORE UPDATE ON research_template_schema_receipt BEGIN SELECT RAISE(ABORT,'IMMUTABLE_RESEARCH_SCHEMA_RECEIPT'); END;
 CREATE TRIGGER research_template_schema_receipt_no_delete BEFORE DELETE ON research_template_schema_receipt BEGIN SELECT RAISE(ABORT,'IMMUTABLE_RESEARCH_SCHEMA_RECEIPT'); END;`;
const COLUMNS='template_id,version,parent_version,execution_digest,capability_id,capability_version,definition_json,created_at';
export const hasResearchSchema=(db:DatabaseSync)=>!!db.prepare("SELECT 1 FROM sqlite_schema WHERE name GLOB 'research_template_schema_receipt*' LIMIT 1").get();
export function researchSchemaSql(migration:string):string{
 const parent=personalSchemaSql(migration),table=parent.match(/CREATE TABLE IF NOT EXISTS cp_a0_template_version\([\s\S]*?;\n/);
 if(!table)throw Error('RESEARCH_SCHEMA_SOURCE_MISSING');
 const old="CHECK(template_id IN('local-short-film','personal-short-film'))";
 const pair=table[0].match(/CHECK\(length\(execution_digest\)=64 AND \(.*\)\)/)?.[0];
 if(!table[0].includes(old)||!pair)throw Error('RESEARCH_SCHEMA_SOURCE_DRIFT');
 const widened=table[0].replace(old,"CHECK(template_id IN('local-short-film','personal-short-film','personal-research-film'))")
  .replace(pair,pair.slice(0,-2)+` OR (template_id='personal-research-film' AND execution_digest='${RESEARCH_PLAN_DIGEST}')))`);
 return parent.replace(table[0],widened);
}
const expected=new Map<string,{base:string;personal:string}>();
/** Derive ancestry only from trusted shipped DDL, never execute SQL stored in a receipt. */
function trustedAncestry(migration:string,baseDDL:string){
 const key=hash(migration+baseDDL);const found=expected.get(key);if(found)return found;
 const store=new RevisionStore();const scratch=store.compose(db=>db);
 try{
  scratch.exec(baseDDL);scratch.exec(migration);const base=agentSchemaFingerprint(scratch);
  scratch.prepare('INSERT INTO agent_driven_schema_receipt VALUES(?,?,?)').run('cp-a0-r4',hash(migration),base);
  migratePersonalSchema(scratch,':memory:',migration,baseDDL);
  const value={base,personal:agentSchemaFingerprint(scratch)};expected.set(key,value);return value;
 }finally{store.close();}
}
function ancestors(db:DatabaseSync){return {base:db.prepare('SELECT * FROM agent_driven_schema_receipt').all(),personal:db.prepare('SELECT * FROM personal_template_schema_receipt').all()};}
/** Boolean-only inspection for local migration diagnostics; no SQL, paths or receipt bytes escape. */
export function researchSchemaChecks(db:DatabaseSync,migration:string,baseDDL:string):Readonly<Record<string,boolean>>{
 const checks:Record<string,boolean>={};
 try{
  checks.receipt_namespace=matchesFrozenSchemaNamespace(db,RECEIPT,'research_template_schema_receipt');
  checks.personal_namespace=matchesFrozenSchemaNamespace(db,PERSONAL_TEMPLATE_RECEIPT_DDL,'personal_template_schema_receipt');
  const rows=db.prepare('SELECT * FROM research_template_schema_receipt').all(),row=rows[0],parent=ancestors(db);
  const known=trustedAncestry(migration,baseDDL);checks.trusted_ancestry_built=true;
  const base=parent.base[0],personal=parent.personal[0],target=researchSchemaSql(migration);
  checks.receipt_identity=rows.length===1&&row?.id==='personal-research-film@1';
  checks.base_identity=parent.base.length===1&&base?.id==='cp-a0-r4'&&base.schema_sha256===hash(migration);
  checks.base_fingerprint=base?.schema_fingerprint===known.base;
  checks.personal_identity=parent.personal.length===1&&personal?.id==='personal-short-film@1';
  checks.personal_from=personal?.from_fingerprint===known.base;
  checks.personal_to=personal?.to_fingerprint===known.personal;
  checks.personal_target=personal?.target_schema_sha256===hash(personalSchemaSql(migration));
  checks.research_from=row?.from_fingerprint===known.personal;
  checks.research_to=row?.to_fingerprint===agentSchemaFingerprint(db);
  checks.ancestor_binding=row?.ancestor_sha256===hash(JSON.stringify(parent));
  checks.research_target=row?.target_schema_sha256===hash(target);
  checks.target_schema=matchesFrozenAgentSchema(db,target,baseDDL);
 }catch{checks.diagnostic_unreadable=false;}
 return checks;
}
export function verifyResearchSchema(db:DatabaseSync,migration:string,baseDDL:string):boolean{
 const checks=researchSchemaChecks(db,migration,baseDDL);return Object.keys(checks).length===15&&Object.values(checks).every(Boolean);
}

export function migrateResearchSchema(db:DatabaseSync,path:string,migration:string,baseDDL:string,hooks:{afterCopy?:()=>void}={}):void{
 if(db.isTransaction)throw Error('RESEARCH_SCHEMA_MIGRATION_INSIDE_TRANSACTION');
 if(hasResearchSchema(db)){if(!verifyResearchSchema(db,migration,baseDDL))throw Error('RESEARCH_SCHEMA_UNVERIFIABLE');return;}
 if(!verifyPersonalSchema(db,migration,baseDDL))throw Error('RESEARCH_SCHEMA_PARENT_DRIFT');
 const before=JSON.stringify(db.prepare('SELECT '+COLUMNS+' FROM cp_a0_template_version ORDER BY template_id,version').all()),parent=JSON.stringify(ancestors(db)),from=agentSchemaFingerprint(db);
 let backup='',backupHash='';
 if(path!==':memory:'){
  // The sealed copy is the only thing that may be opened by a second connection, and it is
  // verified before the live database is touched: a refusal here leaves the live database
  // exactly as it was, because the transaction below has not been opened yet.
  const sealed=sealBackup(db,path,'pre-research-v1');
  backup=sealed.path;
  verifySealedBackup(sealed,path,'RESEARCH_BACKUP_UNVERIFIABLE',(copy)=>
   verifyPersonalSchema(copy,migration,baseDDL)&&JSON.stringify(copy.prepare('SELECT '+COLUMNS+' FROM cp_a0_template_version ORDER BY template_id,version').all())===before);
  backupHash=sealed.sha256;
 }
 const target=researchSchemaSql(migration),table=target.match(/CREATE TABLE IF NOT EXISTS cp_a0_template_version\([\s\S]*?;\n/)![0];
 const triggers=migration.match(/CREATE TRIGGER IF NOT EXISTS cp_a0_template_version_(?:update|delete) [^\n]+/g);if(triggers?.length!==2)throw Error('RESEARCH_TRIGGER_SOURCE_DRIFT');
 db.exec('PRAGMA foreign_keys=OFF');if(db.prepare('PRAGMA foreign_keys').get()?.foreign_keys!==0)throw Error('RESEARCH_MIGRATION_INSIDE_TRANSACTION');
 try{
  db.exec('BEGIN IMMEDIATE');
  try{
   if(!verifyPersonalSchema(db,migration,baseDDL)||from!==agentSchemaFingerprint(db)||JSON.stringify(ancestors(db))!==parent)throw Error('RESEARCH_SCHEMA_PARENT_MOVED');
   db.exec(table.replace('cp_a0_template_version(', 'research_template_version_next('));
   db.exec('INSERT INTO research_template_version_next('+COLUMNS+') SELECT '+COLUMNS+' FROM cp_a0_template_version');hooks.afterCopy?.();
   if(JSON.stringify(db.prepare('SELECT '+COLUMNS+' FROM research_template_version_next ORDER BY template_id,version').all())!==before)throw Error('RESEARCH_SCHEMA_COPY_MISMATCH');
   db.exec('DROP TABLE cp_a0_template_version; ALTER TABLE research_template_version_next RENAME TO cp_a0_template_version;');for(const t of triggers)db.exec(t);
   if(db.prepare('PRAGMA foreign_key_check').all().length||!matchesFrozenAgentSchema(db,target,baseDDL))throw Error('RESEARCH_SCHEMA_TARGET_DRIFT');
   db.exec(RECEIPT);db.prepare('INSERT INTO research_template_schema_receipt VALUES(?,?,?,?,?,?,?)').run('personal-research-film@1',from,agentSchemaFingerprint(db),hash(target),hash(parent),backup,backupHash);
   if(!verifyResearchSchema(db,migration,baseDDL))throw Error('RESEARCH_SCHEMA_RECEIPT_FAILURE:'+Object.entries(researchSchemaChecks(db,migration,baseDDL)).filter(([,ok])=>!ok).map(([name])=>name).join(','));db.exec('COMMIT');
  }catch(e){db.exec('ROLLBACK');throw e;}
 }finally{db.exec('PRAGMA foreign_keys=ON');}
 if(db.prepare('PRAGMA foreign_keys').get()?.foreign_keys!==1)throw Error('RESEARCH_FOREIGN_KEYS_DISABLED');
}
