import {expect,it} from 'vitest';
import {join} from 'node:path';
import {preparedDraftFixture,waitForCompletedDraft,registryFacts} from '../integration/helpers/created-draft-fixture.js';
import {createTrustedCallerContext} from '../../../src/host/creative/trusted-context.js';
import {readTaskFrozenCover,resolveCoverRoots} from '../../../src/host/media/project-cover-runtime.js';
import {freezeProjectCover,frozenProjectCoverDocument,readFrozenProjectCover} from '../../../src/host/media/project-cover-freeze.js';
import {projectCoverBinding} from '../../../src/host/media/project-cover-adoption.js';
import {bindProjectCoverSelection,produceProjectCoverCandidates,projectCoverDraftFacts,type ProjectCoverResolver} from '../../../src/host/media/project-cover-candidate.js';
import type {CoverBinding} from '../../../src/contracts/agent-driven-types.js';

/**
 * NL-010 封面：**冻结事实的派生 provenance**（处理器与装配器层）。
 *
 * 这一版只写测试，断言的是真实处理器与真实装配器：
 *
 * - 冻结写出的**真实**冻结事实带着**派生 provenance**（`derived` + lineage 指名源资产），
 *   真实候选 PNG 真的进了交付闭包；
 * - 「停发」（关闭派生权限）只停新派生：读根不动，旧任务的冻结封面照样读回、照样
 *   进入交付闭包；
 * - 改动之前冻结的旧事实：解析与摘要不变，装配器仍按它自己的规则拒它。
 *
 * 覆盖分层：Host（真实 `CreatedTaskStore` + 真实 `CreatedDraftTaskProcessor` + 真实
 * 装配器）/ Gateway（本文件不打网关）/ 工作台（本文件不跑浏览器）。
 *
 * 封面事实由测试提供（真实候选、真实 PNG 字节、真实冻结文档），因为生产的封面派生
 * 接缝今天在真实守卫处被拒（见 `PROJECT_COVER_TASK_PREPARE_ROUTE_EVIDENCE.md` §3
 * 的 T3）。本文件不声称覆盖那一条。
 */

/**
 * The two shapes of a frozen fact.
 *
 * - `derived`: the shape the production freeze writes TODAY — the derived provenance
 *   of the cover.
 * - `legacy`: the shape the production freeze wrote BEFORE — the source asset's own
 *   source. It is built here by hand, exactly as the old code built it, so the old
 *   facts can be read and judged.
 */
type Shape='derived'|'legacy';

async function coverFixture(shape:Shape){
 let binding:CoverBinding|null=null;
 let readRoot='';
 const f=await preparedDraftFixture(undefined,{
  // The production shape of the processor's cover port: the frozen fact of the task,
  // read against the Host's stable read root.
  cover:async task=>readTaskFrozenCover({binding:binding!,private_candidate_root:readRoot,
   project_id:task.request.project_id,run_id:task.request.execution.run_id}),
  distinctVideoFrames:true});
 const caller=createTrustedCallerContext({principal_id:'owner',channel:'trusted_ui',source:'trusted_ui',session_ref:'cover-readback-fixture'});
 const resolver:ProjectCoverResolver={resolve:(project,assetId,who)=>f.registry.resolve(project,assetId,who)};
 const video=registryFacts(f).find(asset=>asset.media.kind==='video');
 if(!video)throw Error('The fixture project has no registered video');
 // A REAL compiled candidate set: real frames, real PNG bytes, real digests.
 const candidateRoot=join(f.root,'cover-candidates');
 const candidates=await produceProjectCoverCandidates({resolver,caller,project_id:f.projectId,asset_id:video.asset_id,
  fps:{num:30,den:1},frame_indices:[3,11],private_candidate_root:candidateRoot});
 const candidate=candidates[0]!;
 // A FIXTURE confirmation: the shape and the scope are real; the authority behind it
 // belongs to MAIN's intake/answer closure and is not claimed here.
 const confirmation={format:'narralens.project-cover-confirmation@1' as const,project_id:f.projectId,run_id:f.run.run_id,
  principal_id:'owner',answer_ref:'answer-cover-readback',confirmed_at:'2026-12-09T00:00:00.000Z'};
 const selection=bindProjectCoverSelection({candidates,project_id:f.projectId,candidate_set_id:candidate.candidate_set_id,
  cover_id:candidate.cover_id,sha256:candidate.sha256,confirmation,scope:{run_id:f.run.run_id,principal_id:'owner'}});
 // The Host's configuration: the candidate root is configured, the issuing is OFF.
 const roots=resolveCoverRoots({cover_candidate_root:candidateRoot,cover_issuing_enabled:false,created_root:join(f.root,'projects')});
 readRoot=roots.read_root;
 // The REAL freeze of the REAL selection and the REAL candidate.
 const frozen=freezeProjectCover({selection,candidate,review_package_id:'pkg_readback',package_version:1,decision_id:'dec_readback',
  confirmation_id:'cnf_readback',action_digest:candidate.sha256});
 // The legacy shape is the same fact with the source asset's own source: exactly
 // what the freeze wrote before the derived provenance became the frozen one.
 const legacy={...frozen,cover:{...frozen.cover,source:candidate.source}};
 const legacyBinding=projectCoverBinding(legacy);
 const derivedBinding=projectCoverBinding(frozen);
 binding=shape==='derived'?derivedBinding:legacyBinding;
 return {f,candidate,selection,frozen,legacy,binding,legacyBinding,derivedBinding,roots,candidateRoot};
}

/** Wait for the terminal state of the fixture's task. */
async function terminal(f:Awaited<ReturnType<typeof preparedDraftFixture>>):Promise<{state:string;terminal_reason:string|null}>{
 const end=Date.now()+30000;
 let job=f.host.revisions.readJob(f.task.job_id)!;
 while(!['succeeded','failed','attention','cancelled'].includes(job.state)&&Date.now()<end){
  await new Promise<void>(done=>setTimeout(done,20));
  job=f.host.revisions.readJob(f.task.job_id)!;
 }
 return {state:job.state,terminal_reason:job.terminal_reason??null};
}

it('the real freeze output carries the derived provenance, the assembler takes the real candidate PNG, and the frozen media reads back after the issuing is stopped',async()=>{
 const {f,candidate,selection,frozen,binding,roots,candidateRoot}=await coverFixture('derived');
 try{
  // Stopping the issuing does not move the read root.
  expect(roots.may_issue).toBe(false);
  expect(roots.read_root).toBe(candidateRoot);
  expect(resolveCoverRoots({cover_candidate_root:candidateRoot,created_root:join(f.root,'projects')}).read_root).toBe(roots.read_root);
  // The frozen fact's provenance is the DERIVED one and its lineage names the source
  // asset that the selection and the candidate agree on.
  expect(frozen.cover.source.kind).toBe('derived');
  expect(frozen.cover.source).toEqual({kind:'derived',label:candidate.source.label,lineage:[candidate.source_asset_id]});
  expect(frozen.cover.source).toEqual(projectCoverDraftFacts(selection,candidate).source);
  expect(Object.keys(frozen.cover.source).sort().join(',')).toBe('kind,label,lineage');
  // The frozen fact carries no root: the bytes are read through the stable read root.
  expect(JSON.stringify(frozen)).not.toContain(candidateRoot);
  f.worker.start();
  const completed=await waitForCompletedDraft(f);
  await f.worker.close();
  // The assembler really received the cover, and the closure carries its bytes.
  const file=completed.fact.files.find(entry=>entry.relative_path===`cover/cover-${candidate.sha256}.png`);
  expect(file).toBeTruthy();
  expect(file!.sha256).toBe(candidate.sha256);
  expect(file!.bytes).toBe(candidate.bytes);
  // The binding that travelled is the frozen fact of the derived shape.
  expect(JSON.parse(binding.document).cover.source.kind).toBe('derived');
 }finally{await f.close();}
 },180000);

it('a fact frozen before the derived provenance still parses and keeps its digest, and the assembler still refuses it',async()=>{
 const {f,candidate,binding,legacyBinding,derivedBinding}=await coverFixture('legacy');
 try{
  // The OLD fact is read back exactly as it was frozen: the reader is unchanged, so
  // an old fact still parses and its digest still is the digest of its document.
  const read=readFrozenProjectCover({document:binding.document,digest:binding.digest});
  expect(frozenProjectCoverDocument(read)).toBe(binding.document);
  expect(read.cover.source.kind).toBe(candidate.source.kind);
  expect(read.cover.source.kind).not.toBe('derived');
  // The old digest is the digest of the old document, and the new freeze writes a
  // different one: the change is visible in the digest and not only in the shape.
  expect(binding.digest).toBe(legacyBinding.digest);
  expect(binding.digest).not.toBe(derivedBinding.digest);
  // The assembler is unchanged: it still wants a cover that is derived from a
  // registered asset of this draft, so a fact frozen before the change is refused.
  f.worker.start();
  const job=await terminal(f);
  await f.worker.close();
  expect(job.state).toBe('failed');
  expect(job.terminal_reason).toBe('INVALID_DRAFT');
  const prepared=f.host.revisions.compose(db=>db.prepare('SELECT fact_json FROM created_task_prepared WHERE job_id=?').get(f.task.job_id)) as {fact_json:string}|undefined;
  expect(prepared).toBeFalsy();
  // The legacy fact is the old document, byte for byte.
  expect(JSON.parse(binding.document).cover.source).toEqual(candidate.source);
 }finally{await f.close();}
 },180000);
