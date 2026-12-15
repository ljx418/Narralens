import {it,expect,vi} from 'vitest';
import {join} from 'node:path';
import {CreatedNativeSourceReader,NativeSourceReaderError,WorkspaceMembershipChanged} from '../../../src/host/agent-driven/created-native-source-reader.js';
import type {NativeExpectedSourceFacts} from '../../../src/host/m5/openfilm-native-expected.js';
import {CreatedNativeObservation} from '../../../src/host/agent-driven/created-native-observation.js';
import type {NativeObservationSessionBinding,NativeSelectionObservation} from '../../../src/host/m5/native-observation.js';
import {createdProjectFixture} from './helpers/created-project-fixture.js';

it('does not acquire a whole snapshot for empty/time/range selection events, while explicit clip selection still requires a registered producer',async()=>{
 const f=await createdProjectFixture();let observation:CreatedNativeObservation|undefined;
 try{
  const acquire=vi.spyOn(f.app.committedSnapshots,'acquireNativeFacts');
  observation=new CreatedNativeObservation({host:f.host,creation:f.app.creation,authority:f.app.committedSnapshots,workspaces:f.app.nativeWorkspaces,privateRoot:join(f.root,'selection-cost-proof')});
  // Host-only mapper component exercise, not a manufactured native loaded ack.
  const binding:NativeObservationSessionBinding={project_id:f.projectId,native_project_id:'native-selection-cost',bridge_session_id:'bridge-selection-cost',owner_session_ref:f.ui.principal.session_ref,instance_generation:1,revision:f.commit.revision,snapshot_id:f.commit.snapshot_id,source_digest:f.commit.source_digest,workspace:{workspace_ref:'unused-for-selection',revision:f.commit.revision,snapshot_id:f.commit.snapshot_id,source_digest:f.commit.source_digest},isCurrent:()=>true};
  const base={projectId:binding.native_project_id,time:0,refs:[]};
  const unsupported=[base,{...base,range:{start:0,end:1}},{...base,refs:[{kind:'time',time:0}]},{...base,refs:[{kind:'file',path:'film.html'}]}] as NativeSelectionObservation[];
  for(const selection of unsupported)expect(await observation.selectionMapping.mapSelection({binding,selection})).toBeNull();
  expect(acquire).not.toHaveBeenCalled();
  await expect(observation.selectionMapping.mapSelection({binding,selection:{...base,refs:[{kind:'clip',id:'unknown-clip'}]}})).rejects.toMatchObject({code:'CAPABILITY_UNAVAILABLE'});
  expect(acquire).toHaveBeenCalledTimes(1);
  expect(f.host.revisions.activeCommit(f.projectId)).toEqual(f.commit);
 }finally{await observation?.close();await f.close();}
},60000);

it('attempts every captions handle release even when the first release fails',async()=>{
 const f=await createdProjectFixture();let observation:CreatedNativeObservation|undefined;const closed:number[]=[];
 // Cleanup-only fixture, deliberately NOT a source proof or native loaded Ack.
 const spy=vi.spyOn(CreatedNativeSourceReader.prototype,'readSource').mockResolvedValue({captions:{state:'present',value:{cues:[]}},verifyClosure:()=>true,retained:[{close:()=>{closed.push(1);throw Error('fixture close failed');}},{close:()=>closed.push(2)}]} as unknown as NativeExpectedSourceFacts);
 try{
  observation=new CreatedNativeObservation({host:f.host,creation:f.app.creation,authority:f.app.committedSnapshots,workspaces:f.app.nativeWorkspaces,privateRoot:join(f.root,'caption-cleanup-proof')});
  const binding={project_id:f.projectId,native_project_id:'native-cleanup',bridge_session_id:'cleanup',owner_session_ref:'fixture',instance_generation:1,revision:f.commit.revision,snapshot_id:f.commit.snapshot_id,source_digest:f.commit.source_digest,workspace:{workspace_ref:'fixture',revision:f.commit.revision,snapshot_id:f.commit.snapshot_id,source_digest:f.commit.source_digest},isCurrent:()=>true};
  await expect(observation.readCaptions(binding)).rejects.toThrow('NATIVE_CAPTIONS_CLEANUP_FAILED');expect(closed).toEqual([1,2]);
 }finally{spy.mockRestore();await observation?.close();await f.close();}
},60000);

it('re-proves captions once on workspace churn, never across a stale binding or committed change',async()=>{
 const f=await createdProjectFixture();let observation:CreatedNativeObservation|undefined;
 const close=vi.fn();
 const spy=vi.spyOn(CreatedNativeSourceReader.prototype,'readSource');
 try{
  observation=new CreatedNativeObservation({host:f.host,creation:f.app.creation,authority:f.app.committedSnapshots,workspaces:f.app.nativeWorkspaces,privateRoot:join(f.root,'caption-retry-proof')});
  const binding={project_id:f.projectId,native_project_id:'native-cleanup',bridge_session_id:'cleanup',owner_session_ref:'fixture',instance_generation:1,revision:f.commit.revision,snapshot_id:f.commit.snapshot_id,source_digest:f.commit.source_digest,workspace:{workspace_ref:'fixture',revision:f.commit.revision,snapshot_id:f.commit.snapshot_id,source_digest:f.commit.source_digest},isCurrent:()=>true};
  const moved=new WorkspaceMembershipChanged();
  const facts={captions:{state:'present',value:{cues:['new']}},verifyClosure:()=>true,retained:[{close}]} as unknown as NativeExpectedSourceFacts;
  spy.mockRejectedValueOnce(moved).mockResolvedValueOnce(facts);
  await expect(observation.readCaptions(binding)).resolves.toEqual({cues:['new']});
  expect(close).toHaveBeenCalledTimes(1);
  expect(spy).toHaveBeenCalledTimes(2);
  spy.mockReset().mockRejectedValue(moved);
  await expect(observation.readCaptions(binding)).rejects.toBe(moved);
  expect(spy).toHaveBeenCalledTimes(2);
  spy.mockClear();
  await expect(observation.readCaptions({...binding,isCurrent:()=>false})).rejects.toBe(moved);
  expect(spy).toHaveBeenCalledTimes(1);
  const stale=new NativeSourceReaderError('NATIVE_SOURCE_CLOSURE_MOVED','committed source moved');
  spy.mockReset().mockRejectedValue(stale);
  await expect(observation.readCaptions(binding)).rejects.toBe(stale);
  expect(spy).toHaveBeenCalledTimes(1);
 }finally{spy.mockRestore();await observation?.close();await f.close();}
},60000);
