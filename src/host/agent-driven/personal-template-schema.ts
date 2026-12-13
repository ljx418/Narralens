import type { DatabaseSync } from 'node:sqlite';
import { createHash } from 'node:crypto';
import { matchesFrozenAgentSchema,matchesFrozenSchemaNamespace } from './agent-schema-definition.js';
import { sealBackup,verifySealedBackup } from '../projects/sealed-backup-authority.js';
import { PERSONAL_PLAN_DIGEST } from '../creative/execution-profile.js';

const RECEIPT_DDL=`CREATE TABLE personal_template_schema_receipt(
 id TEXT PRIMARY KEY CHECK(id='personal-short-film@1'),from_fingerprint TEXT NOT NULL,
 to_fingerprint TEXT NOT NULL,target_schema_sha256 TEXT NOT NULL,backup_path TEXT NOT NULL,backup_sha256 TEXT NOT NULL);
 CREATE TRIGGER personal_template_schema_receipt_no_update BEFORE UPDATE ON personal_template_schema_receipt BEGIN SELECT RAISE(ABORT,'IMMUTABLE_PERSONAL_SCHEMA_RECEIPT'); END;
 CREATE TRIGGER personal_template_schema_receipt_no_delete BEFORE DELETE ON personal_template_schema_receipt BEGIN SELECT RAISE(ABORT,'IMMUTABLE_PERSONAL_SCHEMA_RECEIPT'); END;`;
export const PERSONAL_TEMPLATE_RECEIPT_DDL=RECEIPT_DDL;
export const hasPersonalSchema=(db:DatabaseSync)=>!!db.prepare("SELECT 1 FROM sqlite_schema WHERE name GLOB 'personal_template_schema_receipt*' LIMIT 1").get();
export function agentSchemaFingerprint(db:DatabaseSync):string{
 return createHash('sha256').update(JSON.stringify(db.prepare("SELECT type,name,tbl_name,sql FROM sqlite_schema WHERE name GLOB 'cp_a0_*' OR name='agent_driven_schema_receipt' ORDER BY type,name").all())).digest('hex');
}
/** The original shipped DDL remains unchanged. Only this one table's registered
 * template/digest pairing widens; all other constraints/triggers are identical. */
export function personalSchemaSql(migration:string):string{
 const table=migration.match(/CREATE TABLE IF NOT EXISTS cp_a0_template_version\([\s\S]*?;\n/);if(!table)throw Error('PERSONAL_SCHEMA_SOURCE_MISSING');
 const old="CHECK(template_id='local-short-film')",oldDigest="CHECK(length(execution_digest)=64 AND execution_digest='b70615d5ad4246caac7d0e770022429de5826831b222447e4be7637e4a07ca32')";
 if(!table[0].includes(old)||!table[0].includes(oldDigest))throw Error('PERSONAL_SCHEMA_SOURCE_DRIFT');
 const next=table[0].replace(old,"CHECK(template_id IN('local-short-film','personal-short-film'))")
  .replace(oldDigest,`CHECK(length(execution_digest)=64 AND ((template_id='local-short-film' AND execution_digest='b70615d5ad4246caac7d0e770022429de5826831b222447e4be7637e4a07ca32') OR (template_id='personal-short-film' AND execution_digest='${PERSONAL_PLAN_DIGEST}')))`);
 return migration.replace(table[0],next);
}
export function verifyPersonalSchema(db:DatabaseSync,migration:string,baseReceiptDDL:string):boolean{
 try{
  if(!matchesFrozenSchemaNamespace(db,RECEIPT_DDL,'personal_template_schema_receipt'))return false;
  const all=db.prepare('SELECT * FROM personal_template_schema_receipt').all(),row=all[0];
  const base=db.prepare("SELECT schema_fingerprint FROM agent_driven_schema_receipt WHERE id='cp-a0-r4'").get();
  const target=personalSchemaSql(migration);
  return all.length===1&&row?.id==='personal-short-film@1'&&row.from_fingerprint===base?.schema_fingerprint
   &&row.to_fingerprint===agentSchemaFingerprint(db)&&row.target_schema_sha256===createHash('sha256').update(target).digest('hex')
   &&matchesFrozenAgentSchema(db,target,baseReceiptDDL);
 }catch{return false;}
}
const COLUMNS='template_id,version,parent_version,execution_digest,capability_id,capability_version,definition_json,created_at';
export function migratePersonalSchema(db:DatabaseSync,databasePath:string,migration:string,baseReceiptDDL:string,hooks:{afterCopy?:()=>void}={}):void{
 if(hasPersonalSchema(db)){if(!verifyPersonalSchema(db,migration,baseReceiptDDL))throw Error('PERSONAL_SCHEMA_UNVERIFIABLE');return;}
 if(!matchesFrozenAgentSchema(db,migration,baseReceiptDDL))throw Error('PERSONAL_SCHEMA_BASE_DRIFT');
 const base=db.prepare("SELECT schema_fingerprint FROM agent_driven_schema_receipt WHERE id='cp-a0-r4'").get();
 if(base?.schema_fingerprint!==agentSchemaFingerprint(db))throw Error('PERSONAL_SCHEMA_BASE_RECEIPT_DRIFT');
 const before=JSON.stringify(db.prepare('SELECT '+COLUMNS+' FROM cp_a0_template_version ORDER BY template_id,version').all());
 let backup='',backupHash='';
 if(databasePath!==':memory:'){
  // The sealed copy is the only thing that may be opened by a second connection, and it is
  // verified before the live database is touched: a refusal here leaves the live database
  // exactly as it was, because the transaction below has not been opened yet.
  const sealed=sealBackup(db,databasePath,'pre-personal-v1');
  backup=sealed.path;
  verifySealedBackup(sealed,databasePath,'PERSONAL_SCHEMA_BACKUP_UNVERIFIABLE',(copy)=>
   JSON.stringify(copy.prepare('SELECT '+COLUMNS+' FROM cp_a0_template_version ORDER BY template_id,version').all())===before);
  backupHash=sealed.sha256;
 }
 const target=personalSchemaSql(migration),table=target.match(/CREATE TABLE IF NOT EXISTS cp_a0_template_version\([\s\S]*?;\n/)![0];
 const triggers=migration.match(/CREATE TRIGGER IF NOT EXISTS cp_a0_template_version_(?:update|delete) [^\n]+/g);
 if(triggers?.length!==2)throw Error('PERSONAL_SCHEMA_TRIGGER_SOURCE_DRIFT');
 db.exec('PRAGMA foreign_keys=OFF');
 if(db.prepare('PRAGMA foreign_keys').get()?.foreign_keys!==0)throw Error('PERSONAL_SCHEMA_MIGRATION_INSIDE_TRANSACTION');
 try{
  db.exec('BEGIN IMMEDIATE');
  try{
   if(!matchesFrozenAgentSchema(db,migration,baseReceiptDDL)||base.schema_fingerprint!==agentSchemaFingerprint(db))throw Error('PERSONAL_SCHEMA_BASE_MOVED');
   db.exec(table.replace('cp_a0_template_version(', 'personal_template_version_next('));
   db.exec('INSERT INTO personal_template_version_next('+COLUMNS+') SELECT '+COLUMNS+' FROM cp_a0_template_version');
   hooks.afterCopy?.();
   if(JSON.stringify(db.prepare('SELECT '+COLUMNS+' FROM personal_template_version_next ORDER BY template_id,version').all())!==before)throw Error('PERSONAL_SCHEMA_COPY_MISMATCH');
   db.exec('DROP TABLE cp_a0_template_version; ALTER TABLE personal_template_version_next RENAME TO cp_a0_template_version;');
   for(const trigger of triggers)db.exec(trigger);
   if(db.prepare('PRAGMA foreign_key_check').all().length)throw Error('PERSONAL_SCHEMA_FOREIGN_KEY_FAILURE');
   if(!matchesFrozenAgentSchema(db,target,baseReceiptDDL))throw Error('PERSONAL_SCHEMA_TARGET_DRIFT');
   db.exec(RECEIPT_DDL);
   db.prepare('INSERT INTO personal_template_schema_receipt VALUES(?,?,?,?,?,?)').run('personal-short-film@1',String(base.schema_fingerprint),agentSchemaFingerprint(db),createHash('sha256').update(target).digest('hex'),backup,backupHash);
   if(!verifyPersonalSchema(db,migration,baseReceiptDDL))throw Error('PERSONAL_SCHEMA_RECEIPT_FAILURE');
   db.exec('COMMIT');
  }catch(error){db.exec('ROLLBACK');throw error;}
 }finally{db.exec('PRAGMA foreign_keys=ON');}
 if(db.prepare('PRAGMA foreign_keys').get()?.foreign_keys!==1)throw Error('PERSONAL_SCHEMA_FOREIGN_KEYS_DISABLED');
}
