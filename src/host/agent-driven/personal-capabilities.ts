import {personalPreviewProfile} from './personal-preview-profile.js';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { canonicalDigest } from '../creative/digest.js';
import { verifyRenderPin, RENDER_PIN } from '../render/upstream-pin.js';
import type { RuntimeCapabilityDescriptor } from './capability-fingerprint.js';
import { A_CAPABILITIES } from './capability-fingerprint.js';
import {RESEARCH_AUTHORIZATION_TTL_SECONDS,RESEARCH_RENDER_TIMEOUT_MS} from '../creative/research-execution-budget.js';

const IMPLEMENTATIONS:Record<RuntimeCapabilityDescriptor['id'],readonly string[]>={
 'clip.prepare':['created-draft-processor.ts','../render/native-draft-assembler.ts','../render/native-draft-plan.ts','../render/native-draft-io.ts','../render/draft-copy-pacer.ts','created-preview-worker.ts','../render/preview-prepared-source.ts','../render/native-render-checkpoints.mjs','created-source-adoption-service.ts'],
 'snapshot.render':['created-render-processor.ts','../render/render-snapshot.ts','../render/native-renderer.ts','../render/openfilm-render-worker.mjs','../render/native-render-checkpoints.mjs'],
 'qc.inspect':['../delivery/qc.ts','../preflight/preflight.ts'],
 'delivery.package':['created-render-processor.ts','../delivery/published-package-store.ts','../delivery/manifest.ts','../delivery/download.ts'],
};
/** Real producer/configuration registration. Readiness means these local executors
 * are assembled and their pinned inputs/tools verify; it is not V1/human acceptance. */
export class PersonalCapabilities {
 readonly #descriptors:readonly RuntimeCapabilityDescriptor[];readonly #sources:ReadonlyMap<string,string>;
 #verified=false;#closed=false;
 constructor(private readonly options:{researchEnabled?:boolean;upstreamRoot:string;width:number;height:number;executorsReady:()=>boolean}){
  const sources=new Map<string,string>();
  const digest=(path:string)=>{const hash=createHash('sha256').update(readFileSync(new URL(path,import.meta.url))).digest('hex');sources.set(path,hash);return hash;};
  const common=['created-run-facts.ts','../creative/research-execution-budget.ts','created-run-authority.ts','research-template-schema.ts','agent-schema.ts','../creative/execution-guard.ts','../creative/research-inputs.ts','personal-preview-profile.ts','personal-use-policy.ts','personal-delivery-root.ts','creation-application.ts','created-task-store.ts','created-task-gate.ts','personal-template-schema.ts','../creative/execution-profile.ts','../creative/fixed-workflow-service.ts','../../contracts/agent-driven-types.ts','../../../contracts/agent-driven-a.schema.json'];
  this.#descriptors=A_CAPABILITIES.map(id=>({id,version:1,implementation_digest:canonicalDigest([...common,...IMPLEMENTATIONS[id]].map(path=>({path,sha256:digest(path)}))),
   configuration_digest:canonicalDigest({format:'personal-local-v1',intended_use:'personal_noncommercial',preview:personalPreviewProfile(options.width,options.height),preview_timeout_ms:1800000,width:options.width,height:options.height,fps:30,render_pin:RENDER_PIN,...(options.researchEnabled?{research_profile:'1ea58843a3acd145b36adca1038fcece4c72e239ce5cd0a668da665a6464961c',research_render_timeout_ms:RESEARCH_RENDER_TIMEOUT_MS,research_preview_timeout_ms:RESEARCH_RENDER_TIMEOUT_MS,research_run_authorization_ttl_seconds:RESEARCH_AUTHORIZATION_TTL_SECONDS}:{}),paid:false,external_write:false})}));
  this.#sources=sources;
 }
 async initialize():Promise<void>{
  this.#verified=false;
  const pin=await verifyRenderPin(this.options.upstreamRoot);if(!pin.ok)return;
  try{for(const binary of ['ffmpeg','ffprobe'])execFileSync(binary,['-version'],{stdio:'ignore',timeout:5000,windowsHide:true});}
  catch{return;}
  this.#verified=true;
 }
 descriptors(){return structuredClone(this.#descriptors);}
 readiness():{available:boolean;reason:string}{
  if(this.#closed||!this.#verified||!this.options.executorsReady())return {available:false,reason:'personal_local_executors_not_ready'};
  try{for(const [path,hash]of this.#sources)if(createHash('sha256').update(readFileSync(new URL(path,import.meta.url))).digest('hex')!==hash)
   return {available:false,reason:'personal_executor_source_changed_restart_required'};}
  catch{return {available:false,reason:'personal_executor_source_unreadable'};}
  return {available:true,reason:'registered_local_executors_and_pinned_tools_verified'};
 }
 close(){this.#closed=true;}
}
