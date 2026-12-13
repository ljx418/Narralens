import type { DatabaseSync } from 'node:sqlite';
import type { RevisionStore } from '../projects/revision-store.js';
import type { PreparedPreviewReceiptV1, PreparedPreviewPartKind } from '../render/assembly-ports.js';
import type { ReviewPart } from '../../contracts/agent-driven-types.js';
import { preparedPreviewRendererIdentityState } from '../../contracts/prepared-preview.js';
import { canonicalDigest, canonicalJson } from '../creative/digest.js';
import { ProductError } from '../creative/trusted-context.js';
import { CreatedPreparedSourceStore } from './created-prepared-source-store.js';
import { matchesFrozenSchemaNamespace } from './agent-schema-definition.js';

const DDL=`CREATE TABLE created_preview_receipt(
 prepared_source_id TEXT PRIMARY KEY REFERENCES created_prepared_source(prepared_source_id),
 project_id TEXT NOT NULL,run_id TEXT NOT NULL,receipt_digest TEXT NOT NULL UNIQUE,
 receipt_json TEXT NOT NULL CHECK(json_valid(receipt_json)));
 CREATE TRIGGER created_preview_receipt_no_update BEFORE UPDATE ON created_preview_receipt BEGIN SELECT RAISE(ABORT,'IMMUTABLE_PREVIEW_RECEIPT'); END;
 CREATE TRIGGER created_preview_receipt_no_delete BEFORE DELETE ON created_preview_receipt BEGIN SELECT RAISE(ABORT,'IMMUTABLE_PREVIEW_RECEIPT'); END;`;
const SLOTS:readonly PreparedPreviewPartKind[]=['preview','narration','subtitles','shot_summary','rights_quality'];
const HASH=/^[a-f0-9]{64}$/, OBJECT=/^obj_[a-f0-9]{32}$/;
function changed():never{throw new ProductError('REVISION_CONFLICT','The prepared preview receipt differs from its source');}

/** Immutable facts of real preview products on the original connection. No new
 * job/review state, no browser path, and no permission to adopt a prepared source. */
export class CreatedPreviewReceipts {
 readonly #db:DatabaseSync;
 readonly #prepared:CreatedPreparedSourceStore;
 #schemaVersion=-1;
 constructor(revisions:RevisionStore){this.#db=revisions.compose(db=>db);this.#prepared=new CreatedPreparedSourceStore(revisions);this.#schema();}
 #schema(){
  const version=Number(this.#db.prepare('PRAGMA schema_version').get()?.schema_version);
  if(version===this.#schemaVersion)return;
  const exists=this.#db.prepare("SELECT 1 FROM sqlite_schema WHERE name GLOB 'created_preview_receipt*' LIMIT 1").get();
  if(!exists)this.#db.exec(DDL);
  else if(!matchesFrozenSchemaNamespace(this.#db,DDL,'created_preview_receipt'))changed();
  this.#schemaVersion=Number(this.#db.prepare('PRAGMA schema_version').get()?.schema_version);
 }
 #validate(receipt:PreparedPreviewReceiptV1){
  if(!receipt||receipt.format!=='narralens.prepared-preview-receipt@1')changed();
  const {receipt_digest,...content}=receipt;
  if(!HASH.test(receipt_digest)||canonicalDigest(content)!==receipt_digest)changed();
  // The renderer identity is OPTIONAL, and its absence is the compatible case: an old
  // receipt and a test double stay readable. Its presence is not: a receipt that
  // carries an identity which is malformed, or which names a digest that is not the
  // digest of its own preview part, is refused — on the write path and on the read
  // path alike.
  if(preparedPreviewRendererIdentityState(receipt)==='INVALID')changed();
  const mapping=this.#prepared.read(receipt.prepared_source_id);
  const prepared=mapping&&this.#db.prepare('SELECT fact_json,fact_digest FROM created_task_prepared WHERE job_id=?').get(mapping.job_id);
  const job=mapping&&this.#db.prepare('SELECT state,terminal_reason FROM job WHERE job_id=?').get(mapping.job_id);
  if(!mapping||!prepared||job?.state!=='succeeded'||job.terminal_reason!=='SOURCE_ONLY'
   ||mapping.project_id!==receipt.project_id||mapping.job_id!==receipt.prepared_job_id
   ||mapping.execution.run_id!==receipt.run_id||mapping.execution.plan_version!==receipt.plan_version
   ||mapping.execution.step_id!==receipt.step_id||mapping.execution.attempt!==receipt.execution_attempt
   ||mapping.plan_sha256!==receipt.plan_digest||mapping.rights_digest!==receipt.rights_digest
   ||mapping.frame_count!==receipt.frame_count||mapping.fps_numerator!==receipt.fps.num||mapping.fps_denominator!==receipt.fps.den)changed();
  const fact=JSON.parse(String(prepared.fact_json));
  if(canonicalDigest(fact)!==prepared.fact_digest||prepared.fact_digest!==mapping.fact_digest||fact.source_digest!==receipt.source_digest)changed();
  const attempt=this.#db.prepare('SELECT lease_attempt FROM created_task_prepared WHERE job_id=?').get(mapping.job_id);
  if(Number(attempt?.lease_attempt)!==receipt.producer_attempt||receipt.parts.length!==SLOTS.length
   ||new Set(receipt.parts.map(p=>p.slot)).size!==SLOTS.length||new Set(receipt.parts.map(p=>p.object_id)).size!==SLOTS.length)changed();
  for(const part of receipt.parts){
   if(!SLOTS.includes(part.slot)||!OBJECT.test(part.object_id)||!HASH.test(part.sha256)||!Number.isSafeInteger(part.bytes)||part.bytes<=0)changed();
   const expected=part.slot==='preview'?'video':part.slot==='narration'?'audio':part.slot==='subtitles'?'text':'json';
   if(part.media_facts.kind!==expected)changed();
   if(part.media_facts.kind==='video'&&(part.media_facts.frame_count!==receipt.frame_count
    ||part.media_facts.fps.num!==receipt.fps.num||part.media_facts.fps.den!==receipt.fps.den))changed();
  }
 }
 record(value:PreparedPreviewReceiptV1):PreparedPreviewReceiptV1{
  this.#schema();const receipt=structuredClone(value);this.#validate(receipt);
  const existing=this.read(receipt.prepared_source_id);
  if(existing){if(canonicalJson(existing)!==canonicalJson(receipt))changed();return existing;}
  this.#db.prepare('INSERT INTO created_preview_receipt(prepared_source_id,project_id,run_id,receipt_digest,receipt_json) VALUES(?,?,?,?,?)')
   .run(receipt.prepared_source_id,receipt.project_id,receipt.run_id,receipt.receipt_digest,canonicalJson(receipt));
  return receipt;
 }
 read(preparedSourceId:string):PreparedPreviewReceiptV1|undefined{
  this.#schema();const row=this.#db.prepare('SELECT * FROM created_preview_receipt WHERE prepared_source_id=?').get(preparedSourceId);
  if(!row)return;
  const receipt=JSON.parse(String(row.receipt_json)) as PreparedPreviewReceiptV1;
  if(receipt.prepared_source_id!==row.prepared_source_id||receipt.project_id!==row.project_id||receipt.run_id!==row.run_id||receipt.receipt_digest!==row.receipt_digest)changed();
  this.#validate(receipt);return receipt;
 }
 byObject(projectId:string,objectId:string):PreparedPreviewReceiptV1|undefined{
  this.#schema();if(!OBJECT.test(objectId))return;
  const rows=this.#db.prepare(`SELECT r.prepared_source_id FROM created_preview_receipt r,json_each(r.receipt_json,'$.parts') p
   WHERE r.project_id=? AND json_extract(p.value,'$.object_id')=? LIMIT 2`).all(projectId,objectId);
  if(rows.length>1)changed();
  return rows[0]?this.read(String(rows[0].prepared_source_id)):undefined;
 }
 static parts(receipt:PreparedPreviewReceiptV1):ReviewPart[]{
  return receipt.parts.map(part=>({kind:part.slot,artifact_ref:{id:part.object_id,version:1,sha256:part.sha256},download_ref:'review_'+part.object_id}));
 }
}
