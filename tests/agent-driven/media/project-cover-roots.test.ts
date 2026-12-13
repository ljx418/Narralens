import {expect,it} from 'vitest';
import {mkdir,mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {readTaskFrozenCover,resolveCoverRoots} from '../../../src/host/media/project-cover-runtime.js';
import {freezeProjectCover} from '../../../src/host/media/project-cover-freeze.js';
import {projectCoverBinding} from '../../../src/host/media/project-cover-adoption.js';
import {bindProjectCoverSelection,type ProjectCoverCandidate} from '../../../src/host/media/project-cover-candidate.js';
import {coverCandidateId,coverCandidateSetId} from '../../../src/host/media/cover-candidate-media.js';

/**
 * NL-010 封面：读根与「是否派生新绑定」是两件事（任务级 `TaskPrepare.cover_binding`）。
 *
 * 这一版只写测试。两条断言：
 *
 *   1. **读根是独立且稳定的配置**：停发（关闭派生权限）不动读根；显式读根优先；
 *      没有候选根就没有可派生的东西（`may_issue` 为假）。
 *   2. **停发之后读回继续**：停发只停新派生；旧任务的冻结封面仍然从同一个稳定读根
 *      读回，运行时只读冻结事实，不读活体候选集。
 *
 * 覆盖分层：Host（生产 `resolveCoverRoots` 与生产 `readTaskFrozenCover`）/ Gateway（本文件
 * 不打网关）/ 工作台（本文件不覆盖浏览器）。
 */

const sha=(data:Uint8Array)=>createHash('sha256').update(data).digest('hex');
const PROJECT='proj_cover_roots';
const RUN='run_cover_roots';
const ASSET='asset_cover_roots';

it('the read root is a stable configuration and the issuing permission is a separate switch',()=>{
 const created='/srv/created';
 // The candidate root is the read root, and the Host may derive.
 const issuing=resolveCoverRoots({cover_candidate_root:'/srv/candidates',created_root:created});
 expect(issuing.read_root).toBe('/srv/candidates');
 expect(issuing.may_issue).toBe(true);
 // STOPPING THE ISSUING DOES NOT MOVE THE READ ROOT.
 const stopped=resolveCoverRoots({cover_candidate_root:'/srv/candidates',cover_issuing_enabled:false,created_root:created});
 expect(stopped.read_root).toBe(issuing.read_root);
 expect(stopped.may_issue).toBe(false);
 // An explicit read root is its own configuration and wins over the candidate root.
 const pinned=resolveCoverRoots({cover_candidate_root:'/srv/candidates',cover_candidate_read_root:'/srv/read',
  cover_issuing_enabled:false,created_root:created});
 expect(pinned.read_root).toBe('/srv/read');
 expect(pinned.may_issue).toBe(false);
 // Without a candidate root there is no candidate set to read and no cover to freeze.
 const bare=resolveCoverRoots({created_root:created});
 expect(bare.read_root).toBe(created+'-cover-candidates');
 expect(bare.may_issue).toBe(false);
 // A blank root is not a root.
 const blank=resolveCoverRoots({cover_candidate_root:'   ',cover_candidate_read_root:'',created_root:created});
 expect(blank.read_root).toBe(created+'-cover-candidates');
 expect(blank.may_issue).toBe(false);
 // The issuing is off by the switch, not by the absence of the read root.
 const readOnly=resolveCoverRoots({cover_candidate_read_root:'/srv/read',created_root:created});
 expect(readOnly.read_root).toBe('/srv/read');
 expect(readOnly.may_issue).toBe(false);
});

/**
 * A REAL compiled candidate: real PNG bytes on disk, the real identities, the real
 * frozen binding. Only the source media is synthetic (a solid colour frame).
 */
async function compiledCover(root:string):Promise<{binding:ReturnType<typeof projectCoverBinding>;png:Buffer;relative:string}>{
 const sourceSha='a'.repeat(64);
 const setId=coverCandidateSetId(PROJECT,ASSET,sourceSha,[3,11]);
 const relative=`${PROJECT}/${setId}/cover.png`;
 await mkdir(join(root,PROJECT,setId),{recursive:true});
 const pngPath=join(root,relative);
 execFileSync('ffmpeg',['-nostdin','-hide_banner','-v','error','-f','lavfi','-i','color=c=0x8a1c1c:s=320x180:d=1','-frames:v','1',pngPath],{windowsHide:true,timeout:60000});
 const png=await readFile(pngPath);
 const size={width:png.readUInt32BE(16),height:png.readUInt32BE(20)};
 const coverId=coverCandidateId(PROJECT,ASSET,3,sha(png));
 const candidate:ProjectCoverCandidate={cover_id:coverId,candidate_set_id:setId,project_id:PROJECT,source_asset_id:ASSET,
  source_sha256:sourceSha,frame_index:3,relative_path:relative,media_type:'image/png',sha256:sha(png),bytes:png.byteLength,
  width:size.width,height:size.height,source:{kind:'derived',label:'Derived from the registered project video',lineage:[ASSET]},
  license:{status:'cleared',label:'Diagnostic fixture only',commercial_use:true},rights_ref:'rights_diagnostic'};
 const selection=bindProjectCoverSelection({candidates:[candidate],project_id:PROJECT,candidate_set_id:setId,cover_id:coverId,sha256:candidate.sha256,
  confirmation:{format:'narralens.project-cover-confirmation@1',project_id:PROJECT,run_id:RUN,principal_id:'owner',answer_ref:'answer_diagnostic',confirmed_at:'2026-12-09T00:00:00.000Z'},
  scope:{run_id:RUN,principal_id:'owner'}});
 const frozen=freezeProjectCover({selection,candidate,review_package_id:'pkg_diagnostic',package_version:1,decision_id:'dec_diagnostic',
  confirmation_id:'cnf_diagnostic',action_digest:candidate.sha256});
 return {binding:projectCoverBinding(frozen),png,relative};
}

it('after the issuing is stopped the frozen media of an old task still reads back from the same stable read root',async()=>{
 const tmp=await mkdtemp(join(tmpdir(),'narralens-cover-roots-'));
 try{
  const candidateRoot=join(tmp,'candidates');
  const {binding,png,relative}=await compiledCover(candidateRoot);
  // The Host's configuration: the candidate root is configured and the issuing is off.
  const roots=resolveCoverRoots({cover_candidate_root:candidateRoot,cover_issuing_enabled:false,created_root:join(tmp,'projects')});
  expect(roots.read_root).toBe(candidateRoot);
  expect(roots.may_issue).toBe(false);
  // The frozen fact carries NO root: only the location inside the private root.
  expect(binding.document).not.toContain(candidateRoot);
  expect(JSON.parse(binding.document).cover.relative_path).toBe(relative);
  // The old task's frozen cover reads back from the stable read root.
  const cover=readTaskFrozenCover({binding,private_candidate_root:roots.read_root,project_id:PROJECT,run_id:RUN});
  expect(cover).toBeTruthy();
  expect(cover!.sha256).toBe(sha(png));
  expect(cover!.absolute_path).toBe(join(candidateRoot,relative));
  // The bytes really are there, under the read root.
  expect(sha(await readFile(cover!.absolute_path))).toBe(sha(png));
  // The runtime reads the FROZEN fact only: the live candidate set is gone and the
  // frozen cover still reads back.
  await writeFile(join(candidateRoot,PROJECT,JSON.parse(binding.document).selection.candidate_set_id,'covers.json'),
   '{"format":"narralens.cover-candidates@1","covers":[]}');
  expect(readTaskFrozenCover({binding,private_candidate_root:roots.read_root,project_id:PROJECT,run_id:RUN})).toBeTruthy();
  // And a fact of another run is still refused: stopping the issuing does not loosen
  // the runtime's own proof.
  expect(()=>readTaskFrozenCover({binding,private_candidate_root:roots.read_root,project_id:PROJECT,run_id:'run_another'})).toThrow();
 }finally{await rm(tmp,{recursive:true,force:true});}
},60000);
