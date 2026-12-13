import {afterEach,describe,expect,it} from 'vitest';
import {mkdir,readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {preparedDraftFixture,waitForCompletedDraft,registryFacts} from '../integration/helpers/created-draft-fixture.js';
import {createTrustedCallerContext} from '../../../src/host/creative/trusted-context.js';
import {
  bindProjectCoverSelection,
  produceProjectCoverCandidates,
  readPreparedSourceCover,
  registeredAssetIds,
  resolveConfirmedProjectCover,
  type ConfirmedProjectCover,
  type ProjectCoverConfirmation,
  type ProjectCoverResolver,
  type ProjectCoverScope,
} from '../../../src/host/media/project-cover-candidate.js';
import {CreatedPreparedSourceStore} from '../../../src/host/agent-driven/created-prepared-source-store.js';
import {CreativeProjectAuthority} from '../../../src/host/agent-driven/creative-project-authority.js';
import {CreatedSourceFactsReader} from '../../../src/host/agent-driven/created-source-facts-reader.js';
import type {NativeDraftCover} from '../../../src/host/render/assembly-ports.js';

/**
 * THE READ-BACK OF A PREPARED SOURCE THAT HAS A COVER (PROJECT_COVER_CANDIDATE_REPORT §5(d)-(e)).
 *
 * The facts reader is the Host's own reader of a prepared source: it re-opens the
 * staged bytes, re-proves the plan with the verifier and reports the facts an
 * impact is computed from. A cover is NOT registered media, so the cover itself must
 * never be looked up in the asset registry, and it must never add a rights entry.
 *
 * What this file proves, against real production code and real bytes:
 *
 * - a prepared source WITH a cover is really read back, and the reader finds the
 *   cover in the closure and the cover in the roots;
 * - the cover has no registration row, so the reader looks up exactly the assets
 *   that really are registered, and the rights it reports are the rights of the
 *   registered assets only;
 * - a prepared source WITHOUT a cover is unchanged: the ids the reader looks up are
 *   the very ids it looked up before, and no cover appears anywhere.
 *
 * What this file does NOT prove, and must never be read as proving:
 *
 * - the CONFIRMATION is a fixture fact, not a workbench answer. The real
 *   `narralens.project-cover-confirmation@1` is minted by the intake/answer closure
 *   MAIN owns; the interface and the timing of that wiring are in
 *   `docs/execution/nl-010-services-delivery/PROJECT_COVER_WIRING_NOTE.md`.
 * - no human saw a cover, no UI was exercised, and no OpenFilm render happened.
 * - the media is a synthetic local diagnostic, not an authorised film.
 */
const cleanups:Array<()=>Promise<void>>=[];
afterEach(async()=>{for(const close of cleanups.splice(0).reverse())await close();});

type Fixture=Awaited<ReturnType<typeof preparedDraftFixture>>;

/** The confirmed cover, as the processor's port hands it to the assembler. */
function nativeCover(cover:ConfirmedProjectCover):NativeDraftCover{
  return {project_id:cover.project_id,cover_id:cover.cover_id,candidate_set_id:cover.candidate_set_id,
    source_asset_id:cover.source_asset_id,absolute_path:cover.absolute_path,sha256:cover.sha256,bytes:cover.bytes,
    width:cover.width,height:cover.height,source:cover.source,license:cover.license,rights_ref:cover.rights_ref,
    selection_digest:cover.selection_digest};
}

/**
 * One project with ONE confirmed cover.
 *
 * The cover candidates are really compiled out of the registered video (real frames,
 * real PNG bytes, real digest), the selection is really bound to a candidate set and
 * to a confirmation of the project's own Run scope, and the confirmed cover is really
 * resolved through the registry, so the rights it carries are the rights that are
 * live now.
 */
async function coverFixture():Promise<{f:Fixture;cover:ConfirmedProjectCover}>{
  let confirmed:ConfirmedProjectCover|null=null;
  const f=await preparedDraftFixture(undefined,{cover:async()=>confirmed?nativeCover(confirmed):null,distinctVideoFrames:true});
  cleanups.push(f.close);
  const caller=createTrustedCallerContext({principal_id:'owner',channel:'trusted_ui',source:'trusted_ui',session_ref:'cover-facts-fixture'});
  const resolver:ProjectCoverResolver={resolve:(project,assetId,who)=>f.registry.resolve(project,assetId,who)};
  const video=registryFacts(f).find(asset=>asset.media.kind==='video');
  if(!video)throw Error('The fixture project has no registered video');
  const candidateRoot=join(f.root,'cover-candidates');await mkdir(candidateRoot,{mode:0o700});
  const candidates=await produceProjectCoverCandidates({resolver,caller,project_id:f.projectId,asset_id:video.asset_id,
    fps:{num:30,den:1},frame_indices:[3,11],private_candidate_root:candidateRoot});
  const candidate=candidates[0]!;
  const scope:ProjectCoverScope={run_id:f.run.run_id,principal_id:'owner'};
  // A FIXTURE confirmation: the shape and the scope are real, the authority behind it
  // belongs to MAIN's intake/answer closure and is not claimed here.
  const confirmation:ProjectCoverConfirmation={format:'narralens.project-cover-confirmation@1',project_id:f.projectId,
    run_id:scope.run_id,principal_id:scope.principal_id,answer_ref:'answer-cover-facts-fixture',confirmed_at:'2026-12-08T00:00:00.000Z'};
  const selection=bindProjectCoverSelection({candidates,project_id:f.projectId,candidate_set_id:candidate.candidate_set_id,
    cover_id:candidate.cover_id,sha256:candidate.sha256,confirmation,scope});
  const cover=await resolveConfirmedProjectCover({resolver,caller,project_id:f.projectId,candidate_set_id:candidate.candidate_set_id,
    cover_id:candidate.cover_id,sha256:candidate.sha256,selection,confirmation,scope,private_candidate_root:candidateRoot});
  confirmed=cover;
  return {f,cover};
}

/** The Host's own reader of a prepared source, over the real project. */
function factsReader(f:Fixture):CreatedSourceFactsReader{
  return new CreatedSourceFactsReader({host:f.host,authority:new CreativeProjectAuthority(f.app.creation),
    prepared:new CreatedPreparedSourceStore(f.host.revisions),tasks:f.tasks,assets:f.registry,verifier:f.verifier,
    selection:{currentSelectionVersion:()=>0},stageDomainRoot:f.taskRoot});
}

/** The prepared source the production processor really registered for this job. */
function preparedSourceId(f:Fixture):string{
  const row=f.host.revisions.compose(db=>db.prepare('SELECT prepared_source_id FROM created_prepared_source WHERE project_id=? AND job_id=?').get(f.projectId,f.task.job_id)) as {prepared_source_id:string}|undefined;
  if(!row)throw Error('The prepared source of this job was not registered');
  return row.prepared_source_id;
}

describe('reading back a prepared source that has a cover',()=>{
  it('reads the cover back without looking it up in the registry',async()=>{
    const {f,cover}=await coverFixture();
    f.worker.start();
    const completed=await waitForCompletedDraft(f);
    await f.worker.close();
    const reader=factsReader(f);cleanups.push(()=>reader.close());
    const input={project_id:f.projectId,prepared_source_id:preparedSourceId(f),execution:f.task.request.execution};
    // The real read: the reader re-opens the staged bytes and re-proves the plan.
    const proof=await reader.acquire(input,'owner');
    const facts=reader.assertCurrent(input,'owner',proof);
    const metadata=JSON.parse(await readFile(join(completed.root,'prepared-native.json'),'utf8')) as {assets:Array<{asset_id:string}>};
    const draft=JSON.parse(await readFile(join(completed.root,'draft-plan.json'),'utf8')) as Record<string,unknown>;
    const frozen=readPreparedSourceCover(draft);
    expect(frozen).not.toBeNull();
    // The cover really is one of the prepared assets of this source ...
    expect(metadata.assets.map(asset=>asset.asset_id)).toContain(frozen!.asset_id);
    // ... and it has NO registration row of its own: an image cannot be registered.
    expect(registryFacts(f).map(asset=>asset.asset_id)).not.toContain(frozen!.asset_id);
    // So the reader looks up exactly the assets that really are registered.
    expect([...registeredAssetIds(metadata.assets,frozen)].sort()).toEqual(registryFacts(f).map(asset=>asset.asset_id).sort());
    // The cover is in the closure and in the roots the facts report.
    const file=facts.files.find(entry=>entry.relative_path===frozen!.relative_path);
    expect(file?.sha256).toBe(cover.sha256);
    expect(file?.bytes).toBe(cover.bytes);
    expect(facts.roots).toContain(frozen!.relative_path);
    // The rights of the facts are the rights of the REGISTERED assets: the cover
    // rides on the registration of the asset it was derived from and adds no entry.
    expect(facts.rights).toHaveLength(2);
    expect(facts.rights.map(right=>right.ref_id).sort()).toEqual(registryFacts(f).map(asset=>asset.rights_ref).sort());
    expect(facts.rights_digest).toBe(completed.fact.rights_digest);
    reader.release(proof);
  },180000);

  it('leaves a prepared source without a cover unchanged',async()=>{
    const f=await preparedDraftFixture();cleanups.push(f.close);
    f.worker.start();
    const completed=await waitForCompletedDraft(f);
    await f.worker.close();
    const reader=factsReader(f);cleanups.push(()=>reader.close());
    const input={project_id:f.projectId,prepared_source_id:preparedSourceId(f),execution:f.task.request.execution};
    const proof=await reader.acquire(input,'owner');
    const facts=reader.assertCurrent(input,'owner',proof);
    const metadata=JSON.parse(await readFile(join(completed.root,'prepared-native.json'),'utf8')) as {assets:Array<{asset_id:string}>};
    const draft=JSON.parse(await readFile(join(completed.root,'draft-plan.json'),'utf8')) as Record<string,unknown>;
    // An ordinary source has no cover block at all, and its absence is never a gate.
    expect(readPreparedSourceCover(draft)).toBeNull();
    // The ids this reader looks up are the very ids it looked up before the cover
    // support existed: every prepared asset of an ordinary source is registered.
    expect([...registeredAssetIds(metadata.assets,null)]).toEqual(metadata.assets.map(asset=>asset.asset_id));
    expect(facts.rights).toHaveLength(2);
    expect(facts.rights.map(right=>right.ref_id).sort()).toEqual(registryFacts(f).map(asset=>asset.rights_ref).sort());
    expect(facts.rights_digest).toBe(completed.fact.rights_digest);
    expect(facts.files.some(entry=>entry.relative_path.startsWith('cover/'))).toBe(false);
    expect(facts.roots.some(root=>root.startsWith('cover/'))).toBe(false);
    reader.release(proof);
  },180000);
});
