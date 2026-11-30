import type { RevisionStore } from '../projects/revision-store.js';
import type { ProjectCreationStore } from '../projects/project-creation-store.js';
import type { FixedWorkflowService } from '../creative/fixed-workflow-service.js';
import type { ReviewPackage, Ref } from '../../contracts/agent-driven-types.js';
import type { PreparedPreviewReceiptV1 } from '../render/assembly-ports.js';
import type { ReviewMediaBinding, ReviewMediaBindingPort } from './review-media-http.js';
import { ProductSqliteRepository } from './product-sqlite-repository.js';
import { CreatedPreparedSourceStore } from './created-prepared-source-store.js';
import { CreatedPreviewReceipts } from './created-preview-receipts.js';
import { canonicalDigest } from '../creative/digest.js';
import { createTrustedCallerContext } from '../creative/trusted-context.js';

/** Only persisted receipt + original current Run/review rows can resolve a medium.
 * Object IDs, source mappings and download references alone grant nothing. */
export class CreatedPreviewBindings implements ReviewMediaBindingPort {
 readonly #repository:ProductSqliteRepository;
 readonly #prepared:CreatedPreparedSourceStore;
 constructor(private readonly options:{revisions:RevisionStore;creation:ProjectCreationStore;
  workflow:FixedWorkflowService;receipts:CreatedPreviewReceipts}){
  this.#repository=new ProductSqliteRepository(options.revisions);
  this.#prepared=new CreatedPreparedSourceStore(options.revisions);
 }
 async #current(receipt:PreparedPreviewReceiptV1,objectId:string):Promise<ReviewMediaBinding|null>{
  const owner=this.options.creation.ownerOf(receipt.project_id);if(!owner)return null;
  // Host-internal read context; not a UI session, approval or caller-selected actor.
  const caller=createTrustedCallerContext({principal_id:owner,channel:'authenticated',source:'driver_relay',session_ref:'preview-binding-read'});
  return this.#repository.transaction(tx=>{
   const current=this.options.workflow.readCurrentRunInTransaction(tx,receipt.project_id,caller);
   if(!current||current.run_id!==receipt.run_id||['cancelled','failed'].includes(current.state))return null;
   const mapping=this.#prepared.read(receipt.prepared_source_id),bound=this.#prepared.packageBinding(receipt.prepared_source_id);
   if(!mapping||!bound||bound.receipt_digest!==receipt.receipt_digest||mapping.execution.run_scope_digest!==current.scope_digest)return null;
   const review=tx.get('review_request',{project_id:receipt.project_id,run_id:receipt.run_id,review_id:bound.package_id});
   if(!review||!['pending','accepted'].includes(review.state)||review.artifact_version!==bound.package_version)return null;
   const artifact=tx.get('artifact_version',{project_id:receipt.project_id,artifact_id:review.artifact_id,version:review.artifact_version});
   const head=tx.get('artifact_head',{project_id:receipt.project_id,artifact_id:review.artifact_id});
   const document=artifact?.content_json as ReviewPackage|undefined;
   if(!artifact||!head||head.draft_version!==review.artifact_version||!document||canonicalDigest(document)!==review.package_digest
    ||artifact.content_digest!==review.package_digest||document.project_id!==receipt.project_id||document.run_id!==receipt.run_id
    ||document.package_id!==bound.package_id||document.version!==bound.package_version||document.output_digest!==receipt.source_digest)return null;
   const run=tx.get('run',{project_id:receipt.project_id,run_id:receipt.run_id});
   const lineage=run?.checkpoint_json.review_packages.find(p=>p.package_id===bound.package_id);
   const attempts=tx.list('step_attempt',{project_id:receipt.project_id,run_id:receipt.run_id,step_id:receipt.step_id});
   const attempt=attempts.find(a=>a.attempt===receipt.execution_attempt);
   if(!run||!lineage||lineage.step_id!==receipt.step_id||lineage.attempt!==receipt.execution_attempt
    ||!['pending','accepted'].includes(lineage.state)||!attempt||attempt.job_id!==receipt.prepared_job_id
    ||['cancelled','stale','failed'].includes(attempt.state)||attempts.some(a=>a.attempt>receipt.execution_attempt))return null;
   const product=receipt.parts.find(p=>p.object_id===objectId);
   const part=document.parts.find(p=>p.artifact_ref.id===objectId);
   if(!product||!part||part.kind!==product.slot||part.artifact_ref.version!==1||part.artifact_ref.sha256!==product.sha256
    ||part.download_ref!=='review_'+objectId)return null;
   return {project_id:receipt.project_id,run_id:receipt.run_id,package_id:bound.package_id,package_version:bound.package_version,
    package_digest:review.package_digest,part:structuredClone(part),receipt:structuredClone(receipt),object_id:objectId,slot:product.slot};
  });
 }
 async currentPart(input:{project_id:string;run_id:string;part_kind:string;artifact_ref:Ref}):Promise<ReviewMediaBinding|null>{
  const receipt=this.options.receipts.byObject(input.project_id,input.artifact_ref.id);
  if(!receipt||receipt.run_id!==input.run_id)return null;
  const current=await this.#current(receipt,input.artifact_ref.id);
  return current&&current.part.kind===input.part_kind&&canonicalDigest(current.part.artifact_ref)===canonicalDigest(input.artifact_ref)?current:null;
 }
 async currentByReference(projectId:string,reference:string):Promise<ReviewMediaBinding|null>{
  if(!/^review_obj_[a-f0-9]{32}$/.test(reference))return null;
  const objectId=reference.slice('review_'.length),receipt=this.options.receipts.byObject(projectId,objectId);
  return receipt?this.#current(receipt,objectId):null;
 }
}
