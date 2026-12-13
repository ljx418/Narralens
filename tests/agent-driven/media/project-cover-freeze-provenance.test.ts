import {expect,it} from 'vitest';
import {coverCandidateId,coverCandidateSetId} from '../../../src/host/media/cover-candidate-media.js';
import {
  bindProjectCoverSelection,
  projectCoverDraftFacts,
  type ProjectCoverCandidate,
  type ProjectCoverConfirmation,
} from '../../../src/host/media/project-cover-candidate.js';
import {
  freezeProjectCover,
  frozenProjectCoverDocument,
  readFrozenProjectCover,
} from '../../../src/host/media/project-cover-freeze.js';
import {projectCoverBinding} from '../../../src/host/media/project-cover-adoption.js';
import {readTaskFrozenCover} from '../../../src/host/media/project-cover-runtime.js';

/**
 * NL-010 封面：**新冻结事实的派生 provenance**（冻结层，无媒体、无文件系统）。
 *
 * 报告 §5 的新发现：冻结写出的封面事实带的是**源资产自己的** source，而装配器要求
 * 的是**派生** provenance（`derived` + lineage 指名源资产）⇒ 那天冻结的封面到不了
 * 装配器。MAIN 批准的最小修复：新冻结事实复用既有 `projectCoverDraftFacts` 的派生
 * provenance；旧事实的解析与摘要保持不变。
 *
 * 这一版证明四件事：
 *
 *   1. 新冻结事实的 provenance 是派生的，lineage 指名**已核验**的源资产；
 *   2. 核验没有被放松：源资产或候选一动，冻结照样拒绝；
 *   3. 旧事实（改动前冻结的）照样解析，摘要照样是它自己的摘要；
 *   4. 运行时读旧事实时交给装配器的事实一个字节都没变。
 *
 * 覆盖分层：Host（本文件是冻结与运行时的事实层）/ Gateway（本文件不打网关）/
 * 工作台（本文件不跑浏览器）。
 */

const PROJECT='proj_cover_provenance';
const RUN='run_cover_provenance';
const OWNER='owner-cover-provenance';
const ASSET='asset_cover_provenance';
const SOURCE_SHA='a'.repeat(64);
const FRAME_SHA='b'.repeat(64);
const LICENSE={status:'cleared' as const,label:'Diagnostic fixture only',commercial_use:true};
// The registered asset's own source: the shape a candidate carries through.
const SOURCE={kind:'owned' as const,label:'Diagnostic local source'};
const SET_ID=coverCandidateSetId(PROJECT,ASSET,SOURCE_SHA,[3,11]);

const CONFIRMATION:ProjectCoverConfirmation={
 format:'narralens.project-cover-confirmation@1',
 project_id:PROJECT,
 run_id:RUN,
 principal_id:OWNER,
 answer_ref:'answer-cover-provenance',
 confirmed_at:'2026-12-09T03:04:05.000Z',
};

function candidateOf(source:ProjectCoverCandidate['source']=SOURCE):ProjectCoverCandidate{
 return {
  cover_id:coverCandidateId(PROJECT,ASSET,3,FRAME_SHA),
  candidate_set_id:SET_ID,
  project_id:PROJECT,
  source_asset_id:ASSET,
  source_sha256:SOURCE_SHA,
  frame_index:3,
  relative_path:`${PROJECT}/${SET_ID}/cover-3.png`,
  media_type:'image/png',
  sha256:FRAME_SHA,
  bytes:4096,
  width:160,
  height:90,
  source,
  license:LICENSE,
  rights_ref:'rights-cover-provenance',
 };
}

function selectionOf(candidate:ProjectCoverCandidate){
 return bindProjectCoverSelection({
  candidates:[candidate],
  project_id:PROJECT,
  candidate_set_id:SET_ID,
  cover_id:candidate.cover_id,
  sha256:candidate.sha256,
  confirmation:CONFIRMATION,
  scope:{run_id:RUN,principal_id:OWNER},
 });
}

function freezeOf(candidate:ProjectCoverCandidate){
 return freezeProjectCover({
  selection:selectionOf(candidate),
  candidate,
  review_package_id:'pkg-cover-provenance',
  package_version:1,
  decision_id:'dec-cover-provenance',
  confirmation_id:'cnf-cover-provenance',
  action_digest:candidate.sha256,
 });
}

/** The fact as it was frozen BEFORE the derived provenance became the frozen one. */
function legacyOf(candidate:ProjectCoverCandidate){
 const frozen=freezeOf(candidate);
 return {...frozen,cover:{...frozen.cover,source:candidate.source}};
}

it('a new frozen fact carries the derived provenance and its lineage names the verified source asset',()=>{
 const candidate=candidateOf();
 const selection=selectionOf(candidate);
 const frozen=freezeOf(candidate);
 // The provenance is the one the draft facts derive, not the source asset's own.
 expect(frozen.cover.source).toEqual(projectCoverDraftFacts(selection,candidate).source);
 expect(frozen.cover.source.kind).toBe('derived');
 expect(Object.keys(frozen.cover.source).sort().join(',')).toBe('kind,label,lineage');
 expect(frozen.cover.source).toEqual({kind:'derived',label:SOURCE.label,lineage:[ASSET]});
 // The label is carried through from the source asset's own source.
 expect(frozen.cover.source.label).toBe(SOURCE.label);
 // The rights are inherited unchanged: the cover carries no rights of its own.
 expect(frozen.cover.license).toEqual(LICENSE);
 expect(frozen.cover.rights_ref).toBe('rights-cover-provenance');
 // The facts of the candidate itself are untouched.
 expect(frozen.cover.relative_path).toBe(candidate.relative_path);
 expect(frozen.cover.bytes).toBe(candidate.bytes);
 expect(frozen.cover.width).toBe(candidate.width);
 expect(frozen.cover.height).toBe(candidate.height);
});

it('the verification is not relaxed: a candidate whose source asset or bytes moved is still refused',()=>{
 const candidate=candidateOf();
 // The selection is the VERIFIED one; the candidate that is offered to the freeze is
 // the one that moved.
 const selection=selectionOf(candidate);
 const freeze=(offered:ProjectCoverCandidate)=>freezeProjectCover({
  selection,
  candidate:offered,
  review_package_id:'pkg-cover-provenance',
  package_version:1,
  decision_id:'dec-cover-provenance',
  confirmation_id:'cnf-cover-provenance',
  action_digest:offered.sha256,
 });
 // The source asset moved: the lineage may never name an unverified asset.
 expect(()=>freeze({...candidate,source_asset_id:'asset-other-cover-provenance'})).toThrow();
 // The source bytes moved.
 expect(()=>freeze({...candidate,source_sha256:'c'.repeat(64)})).toThrow();
 // The bytes of the candidate moved.
 expect(()=>freeze({...candidate,sha256:'d'.repeat(64)})).toThrow();
 // The candidate set moved.
 expect(()=>freeze({...candidate,candidate_set_id:'e'.repeat(32)})).toThrow();
 // The project moved.
 expect(()=>freeze({...candidate,project_id:'proj-other-cover-provenance'})).toThrow();
 // A decision that approved other bytes freezes nothing.
 expect(()=>freezeProjectCover({
  selection,
  candidate,
  review_package_id:'pkg-cover-provenance',
  package_version:1,
  decision_id:'dec-cover-provenance',
  confirmation_id:'cnf-cover-provenance',
  action_digest:'f'.repeat(64),
 })).toThrow();
});

it('a fact frozen before the change still parses and keeps its digest',()=>{
 const candidate=candidateOf();
 const legacy=legacyOf(candidate);
 const binding=projectCoverBinding(legacy);
 // The reader is unchanged: the old document parses, and its canonical text and its
 // digest are the ones it was frozen with.
 const read=readFrozenProjectCover({document:binding.document,digest:binding.digest});
 expect(frozenProjectCoverDocument(read)).toBe(binding.document);
 expect(read.cover.source).toEqual(SOURCE);
 // The old source shape of a generated asset with a location parses as well.
 const located={...candidate,source:{kind:'generated' as const,label:'Diagnostic generated source',uri:'file:///diagnostic/source.mp4'}};
 const legacyLocated=legacyOf(located);
 const locatedBinding=projectCoverBinding(legacyLocated);
 const locatedRead=readFrozenProjectCover({document:locatedBinding.document,digest:locatedBinding.digest});
 expect(locatedRead.cover.source).toEqual(located.source);
 expect(frozenProjectCoverDocument(locatedRead)).toBe(locatedBinding.document);
 // The digest of the old fact is not the digest of the new one: the change is visible.
 const derived=projectCoverBinding(freezeOf(candidate));
 expect(binding.digest).not.toBe(derived.digest);
 expect(readFrozenProjectCover({document:derived.document,digest:derived.digest}).cover.source.kind).toBe('derived');
});

it('the runtime hands the assembler the old fact unchanged',()=>{
 const candidate=candidateOf();
 const binding=projectCoverBinding(legacyOf(candidate));
 const cover=readTaskFrozenCover({
  binding,
  private_candidate_root:'/private/cover-root',
  project_id:PROJECT,
  run_id:RUN,
 });
 expect(cover).not.toBeNull();
 expect(cover!.source).toEqual(SOURCE);
 expect(cover!.absolute_path).toBe(`/private/cover-root/${candidate.relative_path}`);
 expect(cover!.license).toEqual(LICENSE);
 expect(cover!.rights_ref).toBe('rights-cover-provenance');
});
