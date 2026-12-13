/** Offline production-class diagnostic after verified owned Host stop.
 * Reads retained project/snapshot through original services; no Job dispatch,
 * UI approval, source write or independent acceptance claim. */
import {writeFile} from 'node:fs/promises';
const W='/mnt/c/workspace/videoworkline/Narralens-agents/main-integration',root='/home/administrator/.local/state/narralens-v1-personal-film-001';
const {openRuntimeLock,acquireRuntimeLock}=await import(W+'/src/host/agent-driven/owned-runtime.ts');
const {closeSync}=await import('node:fs');
const lock=openRuntimeLock(root);if(!acquireRuntimeLock(lock)){closeSync(lock);throw Error('DIAGNOSTIC_RUNTIME_NOT_EXCLUSIVE');}
const {NarralensHost}=await import(W+'/src/host/server.ts');
const {ProjectCatalog}=await import(W+'/src/host/projects/project-catalog.ts');
const {CreationApplication}=await import(W+'/src/host/agent-driven/creation-application.ts');
let app:any;const host=new NarralensHost({catalog:new ProjectCatalog(new Map()),dbPath:root+'/host.sqlite',snapshotsRoot:root+'/snapshots',adoptionStagingRoot:root+'/adoption-stage',migrationsRoot:root+'/migrations',derivedRoot:root+'/derived',openFilmVendorRoot:'/mnt/c/workspace/videoworkline/Narralens-openfilm-m1b/vendor/openfilm',isolatedStudioRuntimeRoot:root+'/studio-runtime/context-diagnostic-006',
 agentApplication:(h:any)=>app=new CreationApplication(h,{createdRoot:root+'/projects',vendorRoot:'/mnt/c/workspace/videoworkline/Narralens-openfilm-m1b/vendor/openfilm',nativeWorkspaceRoot:root+'/native-workspaces',nativeStage:{width:1920,height:1080},localAssets:{sourceRoot:W+'/var/v1-personal/creator-inputs',storageRoot:root+'/local-assets'}})});
const project='project_4e27e06461904a3e852a910a4bf0c1d2';const report:any={scope:'offline actual production-class diagnostic only',project_id:project};
try{
 report.before=host.revisions.activeCommit(project);
 await host.listen(0);
 const view=await host.projectResolver.resolveNative(project);await host.projections.layoutFor(view);
 const projection=await host.engines.resolve(project).port.inspect({project_id:project,engine:'openfilm',source_digest:view.source_digest},{projectId:project,correlationId:'context-diagnostic',signal:AbortSignal.timeout(30000)});
 report.projection=projection;
 report.resolved_view={revision:view.revision,snapshot_id:view.snapshot_id,frame_count:view.frame_count,fps:view.fps};
 report.transactions=host.revisions.projectTransactions(project).map((t:any)=>({kind:t.kind,state:t.state,revision:t.base_revision+1,snapshot_id:t.snapshot_id}));
 const {createTrustedCallerContext}=await import(W+'/src/host/creative/trusted-context.ts');
 try{report.workbench=await app.createdWorkbench.read(project,createTrustedCallerContext({principal_id:'local-owner',channel:'trusted_ui',source:'trusted_ui',session_ref:'read-only-development-diagnostic'}));}catch(e){report.workbench_error={code:(e as any)?.code,message:String((e as any)?.message),details:(e as any)?.details,stack:String((e as any)?.stack)};}

 const who=app.auth.issue({principal_id:'local-owner',channel:'authenticated',expires_at:Date.now()+60000});
 try{report.context=await app.dispatcher.invoke('context.read',{project_id:project},who.principal);}catch(e){report.context_error={code:(e as any)?.code,message:String((e as any)?.message),details:(e as any)?.details};}
}catch(e){report.outer_error={code:(e as any)?.code,message:String((e as any)?.message),details:(e as any)?.details};}
finally{report.after=host.revisions.activeCommit(project);await host.close();closeSync(lock);await writeFile('/mnt/c/workspace/videoworkline/Narralens/docs/execution/v1-personal/context-diagnostic-006.json',JSON.stringify(report,null,2)+'\n',{flag:'wx'});console.log(JSON.stringify({problems:report.projection?.problems,context_error:report.context_error,workbench_error:report.workbench_error,outer_error:report.outer_error}));}
