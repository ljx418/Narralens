import {it,expect,vi} from 'vitest';
import {RevisionStore} from '../../../src/host/projects/revision-store.js';
import {ProjectCreationStore} from '../../../src/host/projects/project-creation-store.js';
import {ProductSqliteRepository} from '../../../src/host/agent-driven/product-sqlite-repository.js';
import {CreatedRunAuthority} from '../../../src/host/agent-driven/created-run-authority.js';
import {CreatedRunFacts} from '../../../src/host/agent-driven/created-run-facts.js';
import {enableResearchTemplateSchema} from '../../../src/host/agent-driven/agent-schema.js';
import {executionProfile} from '../../../src/host/creative/execution-profile.js';
import {
  A_CAPABILITIES,
  capabilityFingerprint,
  type RuntimeCapabilityDescriptor,
} from '../../../src/host/agent-driven/capability-fingerprint.js';

/** Real SQLite rows and the real product repository. No Host, no media, no fixture
 * processor: the authority and the facts port are exercised against the original
 * database and the original closed adapter. */
const NOW = Math.floor(Date.parse('2026-11-11T00:00:00Z') / 1000);
const AT = '2026-11-11T00:00:00.000Z';
const SCOPE = 'c'.repeat(64);
const INPUT = 'd'.repeat(64);
const FULL: readonly RuntimeCapabilityDescriptor[] = A_CAPABILITIES.map((id, index) => ({
  id,
  version: 1,
  implementation_digest: String(index).repeat(64).replace(/[^a-f0-9]/g, 'a'),
  configuration_digest: 'f'.repeat(64),
}));

function fixture() {
  const revisions = new RevisionStore();
  const creation = new ProjectCreationStore(revisions);
  const repository = new ProductSqliteRepository(revisions);
  const authority = new CreatedRunAuthority({ now: () => NOW, confirmationTtlSeconds: 3600 });
  const factsOptions = { revisions, creation, repository };
  const seed = () => revisions.compose((db) => {
    db.prepare('INSERT OR IGNORE INTO project_state(project_id,revision,updated_at) VALUES(?,1,?)').run('project-1', AT);
    db.prepare("INSERT OR IGNORE INTO cp_a0_template_version(template_id,version,execution_digest,capability_id,capability_version,definition_json,created_at) VALUES('local-short-film',1,'b70615d5ad4246caac7d0e770022429de5826831b222447e4be7637e4a07ca32','clip.prepare','1','{}',?)").run(AT);
    db.prepare("INSERT OR IGNORE INTO cp_a0_run(project_id,run_id,run_scope_digest,template_id,template_version,current_plan_version,state,scope_json,checkpoint_json,created_at) VALUES('project-1','run-1',?,'local-short-film',1,1,'running','{}','{}',?)").run(SCOPE, AT);
    db.prepare("INSERT OR IGNORE INTO cp_a0_plan_version(project_id,run_id,plan_version,run_scope_digest,input_digest,plan_json,created_at) VALUES('project-1','run-1',1,?,?,'{}',?)").run(SCOPE, INPUT, AT);
    db.prepare("INSERT OR IGNORE INTO job(job_id,project_id,kind,payload_digest,state,attempt,max_attempts,cost_status,created_at,updated_at) VALUES('job-1','project-1','snapshot_publish',?,'running',1,3,'unknown',?,?)").run('1'.repeat(64), AT, AT);
    // A review request is the real evidence a review decision is bound to.
    db.prepare("INSERT OR IGNORE INTO cp_a0_artifact_version(project_id,artifact_id,version,kind,schema_version,input_digest,content_digest,content_json,input_refs_json,created_at) VALUES('project-1','artifact-1',1,'chapter',1,?,?,'{}','[]',?)").run(INPUT, INPUT, AT);
    db.prepare("INSERT OR IGNORE INTO cp_a0_review_request(project_id,run_id,plan_version,run_scope_digest,review_id,gate,artifact_id,artifact_version,input_digest,package_digest,state,reuse_review_id,created_at) VALUES('project-1','run-1',1,?,'review-1','sample','artifact-1',1,?,?,'pending',NULL,?)").run(SCOPE, INPUT, '5'.repeat(64), AT);
  });
  return { revisions, creation, repository, authority, factsOptions, seed, close: () => revisions.close() };
}

const confirmation = (over: Partial<Parameters<CreatedRunAuthority['registerConfirmation']>[1]> = {}) => ({
  project_id: 'project-1',
  run_id: 'run-1',
  review_id: null,
  input_digest: INPUT,
  purpose: 'run.authorize' as const,
  authenticated_actor: 'owner',
  session_ref: 'session-1',
  action_digest: '2'.repeat(64),
  issued_at: NOW,
  expires_at: NOW + 600,
  ...over,
});

it('admits an eight-hour research run confirmation only for the same persisted scope; keeps reviews and explicit caps short',async()=>{
 const f=fixture();const authority=new CreatedRunAuthority({now:()=>NOW});
 try{
  f.revisions.compose(db=>enableResearchTemplateSchema(db,':memory:'));f.seed();
  f.revisions.compose(db=>{
   const profile=executionProfile('personal-research-film');
   db.prepare('INSERT INTO cp_a0_template_version VALUES(?,?,?,?,?,?,?,?)').run('personal-research-film',1,null,profile.workflow.execution_digest,'clip.prepare','1',JSON.stringify(profile.workflow),AT);
   db.prepare('INSERT INTO cp_a0_run VALUES(?,?,?,?,?,?,?,?,?,?)').run('project-1','research-1',SCOPE,'personal-research-film',1,1,'ready',JSON.stringify({template_id:'personal-research-film',input_digest:INPUT}),'{}',AT);
  });
  const input=confirmation({run_id:'research-1',action_digest:SCOPE,expires_at:NOW+28800});
  const stored=await f.repository.transaction(tx=>authority.registerConfirmation(tx,input));
  expect(stored.expires_at-stored.issued_at).toBe(28800);
  for(const over of [
   {run_id:'run-1'},{project_id:'foreign-project'},{action_digest:'f'.repeat(64)},
   {input_digest:'e'.repeat(64)},{purpose:'review' as const,review_id:'review-1'},
   {purpose:'change.approve' as const,review_id:'review-1'},{expires_at:NOW+28801},
  ])await expect(f.repository.transaction(tx=>authority.registerConfirmation(tx,{...input,...over}))).rejects.toThrow('confirmation lifetime');
  await expect(f.repository.transaction(tx=>f.authority.registerConfirmation(tx,input))).rejects.toThrow('confirmation lifetime');
  expect(await f.repository.transaction(tx=>tx.list('trusted_confirmation',{project_id:'project-1',run_id:'research-1'}))).toHaveLength(1);
 }finally{await authority.close();f.close();}
});

it('persists the trusted confirmation inside the caller transaction and binds it to the real session', async () => {
  const f = fixture();
  try {
    const record = await f.repository.transaction((tx) => f.authority.registerConfirmation(tx, confirmation()));
    expect(record.channel).toBe('trusted_ui');
    expect(record.confirmation_id).toMatch(/^confirm_[a-f0-9]{32}$/);
    expect(record.authenticated_actor).toBe('owner');
    expect(record.session_ref).toBe('session-1');
    const stored = await f.repository.transaction((tx) => tx.get('trusted_confirmation', {
      project_id: 'project-1', run_id: 'run-1', confirmation_id: record.confirmation_id,
    }));
    expect(stored).toEqual(record);
  } finally { f.close(); }
});

it('refuses a confirmation whose session is no longer active and writes nothing', async () => {
  const f = fixture();
  const guarded = new CreatedRunAuthority({ now: () => NOW, sessionGuard: () => false });
  try {
    await expect(f.repository.transaction((tx) => guarded.registerConfirmation(tx, confirmation())))
      .rejects.toThrow();
    const rows = await f.repository.transaction((tx) => tx.list('trusted_confirmation', { project_id: 'project-1', run_id: 'run-1' }));
    expect(rows).toEqual([]);
  } finally { f.close(); }
});

it.each([
  ['an expired lifetime', { expires_at: NOW + 100000 }],
  ['a lifetime that is not in the future', { expires_at: NOW }],
  ['an issued time in the future', { issued_at: NOW + 10 }],
  ['a review purpose without a review', { purpose: 'review' as const }],
  ['a non hash input digest', { input_digest: 'not-a-digest' }],
  ['a foreign actor', { authenticated_actor: 'a'.repeat(70) }],
] as const)('refuses a confirmation with %s', async (_name, over) => {
  const f = fixture();
  try {
    await expect(f.repository.transaction((tx) => f.authority.registerConfirmation(tx, confirmation(over))))
      .rejects.toThrow();
    const rows = await f.repository.transaction((tx) => tx.list('trusted_confirmation', { project_id: 'project-1', run_id: 'run-1' }));
    expect(rows).toEqual([]);
  } finally { f.close(); }
});

it('rolls the confirmation back with the transaction that wrote it', async () => {
  const f = fixture();
  try {
    await expect(f.repository.transaction((tx) => {
      f.authority.registerConfirmation(tx, confirmation());
      throw Error('the caller transaction failed');
    })).rejects.toThrow('the caller transaction failed');
    const rows = await f.repository.transaction((tx) => tx.list('trusted_confirmation', { project_id: 'project-1', run_id: 'run-1' }));
    expect(rows).toEqual([]);
  } finally { f.close(); }
});

const approval = (over: Partial<Parameters<CreatedRunAuthority['registerApproval']>[1]> = {}) => ({
  project_id: 'project-1',
  run_id: 'run-1',
  run_scope_digest: SCOPE,
  confirmation_id: 'confirm_missing',
  plan_version: 1 as const,
  step_id: 'sample',
  attempt: 1,
  input_digest: INPUT,
  change_id: 'change-1',
  impact_id: 'impact-1',
  base_revision: 1,
  control_revision: 0,
  action_digest: '3'.repeat(64),
  facts_digest: '4'.repeat(64),
  expires_at: NOW + 600,
  ...over,
});

it('returns no approval when the current confirmation, run or attempt is missing', async () => {
  const f = fixture();
  try {
    f.seed();
    // No confirmation at all.
    expect(await f.repository.transaction((tx) => f.authority.registerApproval(tx, approval()))).toBeNull();
    // A confirmation for another purpose is not an adoption approval.
    const review = await f.repository.transaction((tx) => f.authority.registerConfirmation(tx, confirmation({ purpose: 'review', review_id: 'review-1' })));
    expect(await f.repository.transaction((tx) => f.authority.registerApproval(tx, approval({ confirmation_id: review.confirmation_id })))).toBeNull();
    // A run scope that is not the current run.
    const run = await f.repository.transaction((tx) => f.authority.registerConfirmation(tx, confirmation()));
    expect(await f.repository.transaction((tx) => f.authority.registerApproval(tx, approval({ confirmation_id: run.confirmation_id, run_scope_digest: '9'.repeat(64) })))).toBeNull();
    // An attempt that does not exist.
    expect(await f.repository.transaction((tx) => f.authority.registerApproval(tx, approval({ confirmation_id: run.confirmation_id })))).toBeNull();
    // An expired approval.
    expect(await f.repository.transaction((tx) => f.authority.registerApproval(tx, approval({ confirmation_id: run.confirmation_id, expires_at: NOW - 1 })))).toBeNull();
    const rows = await f.repository.transaction((tx) => tx.list('approval', { project_id: 'project-1', run_id: 'run-1' }));
    expect(rows).toEqual([]);
  } finally { f.close(); }
});

it('writes the limited approval only when the current run, attempt and confirmation are real', async () => {
  const f = fixture();
  try {
    f.seed();
    // The execution grant is bound to its OWN run.authorize confirmation; the adoption
    // approval is bound to the change.approve confirmation of the reviewed package.
    const authorize = await f.repository.transaction((tx) => f.authority.registerConfirmation(tx, confirmation({ action_digest: SCOPE })));
    const change = await f.repository.transaction((tx) => f.authority.registerConfirmation(tx, confirmation({ purpose: 'change.approve', review_id: 'review-1', action_digest: '3'.repeat(64), expires_at: NOW + 900 })));
    // The execution grant and the durable attempt of the reviewed execution.
    f.revisions.compose((db) => {
      db.prepare("INSERT OR IGNORE INTO cp_a0_execution_grant(project_id,run_id,grant_id,run_scope_digest,confirmation_id,principal_id,action,capability_id,capability_version,allow_paid,allow_external,state,expires_at) VALUES('project-1','run-1','grant-1',?,?,'owner','clip.prepare','clip.prepare','1',0,0,'active',?)").run(SCOPE, authorize.confirmation_id, NOW + 300);
      db.prepare("INSERT OR IGNORE INTO cp_a0_step_attempt(project_id,run_id,plan_version,run_scope_digest,step_id,attempt,grant_id,input_digest,dependencies_json,state,job_id,output_artifact_id,output_version,updated_at) VALUES('project-1','run-1',1,?,'sample',1,'grant-1',?,'[]','waiting_user','job-1',NULL,NULL,?)").run(SCOPE, INPUT, AT);
    });
    const record = await f.repository.transaction((tx) => f.authority.registerApproval(tx, approval({ confirmation_id: change.confirmation_id })));
    expect(record).not.toBeNull();
    expect(record?.state).toBe('active');
    expect(record?.confirmation_id).toBe(change.confirmation_id);
    expect(record?.plan_version).toBe(1);
    expect(record?.consumed_transaction_id).toBeNull();
    const stored = await f.repository.transaction((tx) => tx.list('approval', { project_id: 'project-1', run_id: 'run-1' }));
    expect(stored).toHaveLength(1);
    expect(stored[0]).toEqual(record);
  } finally { f.close(); }
});

it('answers the project facts from the real authorities and fails closed without a capability', async () => {
  const f = fixture();
  try {
    const facts = new CreatedRunFacts(f.factsOptions);
    const unknown = await facts.readProjectFacts('missing-project');
    expect(unknown.project_id).toBe('missing-project');
    expect(unknown.exists).toBe(false);
    expect(unknown.capability_available).toBe(false);
    expect(unknown.capability_reason).toContain('capability manifest');
    expect(unknown.rights_authorized).toBe(false);
    // The fingerprint is a real digest of the ACTUAL registered descriptors; it is
    // never a constant and it never claims readiness on its own.
    expect(unknown.capability_fingerprint).toMatch(/^[a-f0-9]{64}$/);
    const partial = new CreatedRunFacts({ ...f.factsOptions, capabilities: () => FULL.slice(0, 2) });
    const incomplete = await partial.readProjectFacts('missing-project');
    expect(incomplete.capability_available).toBe(false);
    expect(incomplete.capability_fingerprint).not.toBe(capabilityFingerprint(FULL));
    const complete = new CreatedRunFacts({
      ...f.factsOptions,
      capabilities: () => FULL,
      capabilityReadiness: () => ({ available: true, reason: 'every registered producer reported itself available' }),
    });
    const ready = await complete.readProjectFacts('missing-project');
    expect(ready.capability_fingerprint).toBe(capabilityFingerprint(FULL));
    expect(ready.capability_available).toBe(true);
    // A manifest that is registered but not ready stays unavailable.
    const notReady = new CreatedRunFacts({
      ...f.factsOptions,
      capabilities: () => FULL,
      capabilityReadiness: () => ({ available: false, reason: 'the delivery producer is still starting' }),
    });
    expect((await notReady.readProjectFacts('missing-project')).capability_available).toBe(false);
  } finally { f.close(); }
});

/** D09 boundary negatives use real SQLite, not a fake prepared-source reader. */
async function approvalFixture() {
  const f = fixture(); f.seed();
  const authorize = await f.repository.transaction(tx => f.authority.registerConfirmation(tx, confirmation({action_digest:SCOPE})));
  const change = await f.repository.transaction(tx => f.authority.registerConfirmation(tx,
    confirmation({purpose:'change.approve',review_id:'review-1',action_digest:'3'.repeat(64),expires_at:NOW+900})));
  f.revisions.compose(db => {
    db.prepare("INSERT INTO cp_a0_execution_grant(project_id,run_id,grant_id,run_scope_digest,confirmation_id,principal_id,action,capability_id,capability_version,allow_paid,allow_external,state,expires_at) VALUES('project-1','run-1','grant-1',?,?,'owner','clip.prepare','clip.prepare','1',0,0,'active',?)").run(SCOPE,authorize.confirmation_id,NOW+300);
    db.prepare("INSERT INTO cp_a0_step_attempt(project_id,run_id,plan_version,run_scope_digest,step_id,attempt,grant_id,input_digest,dependencies_json,state,job_id,output_artifact_id,output_version,updated_at) VALUES('project-1','run-1',1,?,'sample',1,'grant-1',?,'[]','waiting_user','job-1',NULL,NULL,?)").run(SCOPE,INPUT,AT);
  });
  return {...f, input:approval({confirmation_id:change.confirmation_id})};
}

it('D09 refuses a prepared id without actual Host proof even with real confirmation and attempt', async () => {
  const f = await approvalFixture();
  try {
    expect(await f.repository.transaction(tx => f.authority.registerApproval(tx,
      {...f.input,change_id:'ps_'+ 'a'.repeat(60)}))).toBeNull();
    expect(await f.repository.transaction(tx => tx.list('approval',{project_id:'project-1',run_id:'run-1'}))).toEqual([]);
  } finally { f.close(); }
});

it.each([
  ['changed action', {action_digest:'9'.repeat(64)}],
  ['extended confirmation lifetime', {expires_at:NOW+901}],
])('D09 refuses %s against the original trusted confirmation', async (_name,over) => {
  const f = await approvalFixture();
  try {
    expect(await f.repository.transaction(tx => f.authority.registerApproval(tx,{...f.input,...over}))).toBeNull();
  } finally { f.close(); }
});

it('D09 confirmation replay returns one original approval and rejects changed bindings', async () => {
  const f = await approvalFixture();
  try {
    const first = await f.repository.transaction(tx => f.authority.registerApproval(tx,f.input));
    expect(first).not.toBeNull();
    expect(await f.repository.transaction(tx => f.authority.registerApproval(tx,f.input))).toEqual(first);
    expect(await f.repository.transaction(tx => f.authority.registerApproval(tx,{...f.input,facts_digest:'8'.repeat(64)}))).toBeNull();
    expect(await f.repository.transaction(tx => tx.list('approval',{project_id:'project-1',run_id:'run-1'}))).toHaveLength(1);
  } finally { f.close(); }
});

// Reserved R2-BRIDGE-D09-REAL-001 only. Actual Host/bootstrap/SOURCE_ONLY worker,
// immutable native draft, asset registry and concrete reader. Package part refs are
// isolated publication metadata fixtures, not preview transport or human acceptance.
async function d09RealFixture(planMutation = false) {
  const {preparedDraftFixture,waitForCompletedDraft} = await import('./helpers/created-draft-fixture.js');
  const {CreatedPreparedSourceStore} = await import('../../../src/host/agent-driven/created-prepared-source-store.js');
  const {CreatedSourceImpactStore} = await import('../../../src/host/agent-driven/created-source-impact-store.js');
  const {CreatedSourceFactsReader} = await import('../../../src/host/agent-driven/created-source-facts-reader.js');
  const {CreatedSourceChangeService} = await import('../../../src/host/agent-driven/created-source-change-service.js');
  const {CreativeProjectAuthority} = await import('../../../src/host/agent-driven/creative-project-authority.js');
  const {ImpactStore} = await import('../../../src/host/impact/impact-store.js');
  const {OperationIdempotencyStore} = await import('../../../src/host/projects/operation-idempotency-store.js');
  const {FixedWorkflowService} = await import('../../../src/host/creative/fixed-workflow-service.js');
  const {canonicalDigest} = await import('../../../src/host/creative/digest.js');
  const {preparedAdoptionPlanDigest} = await import('../../../src/host/agent-driven/created-source-ports.js');
  const {createTrustedCallerContext} = await import('../../../src/host/creative/trusted-context.js');
  const f = await preparedDraftFixture();
  let reader: InstanceType<typeof CreatedSourceFactsReader> | undefined;
  try {
    f.worker.start(); const completed = await waitForCompletedDraft(f); await f.worker.close();
    const prepared = new CreatedPreparedSourceStore(f.host.revisions);
    const impacts = new CreatedSourceImpactStore(f.host.revisions,
      new ImpactStore(f.host.revisions,new OperationIdempotencyStore(f.host.revisions.compose(db=>db))));
    const projectAuthority = new CreativeProjectAuthority(f.app.creation);
    let selection = 0, clock = Math.floor(Date.now()/1000);
    const dependencies = {host:f.host,authority:projectAuthority,tasks:f.tasks,assets:f.registry,
      verifier:f.verifier,selection:{currentSelectionVersion:()=>selection},stageDomainRoot:f.taskRoot};
    reader = new CreatedSourceFactsReader({...dependencies,prepared});
    const execution = f.task.request.execution;
    expect(completed.terminal_reason).toBe('SOURCE_ONLY');
    const mapping = prepared.register({project_id:f.projectId,job_id:f.task.job_id,request_digest:f.task.request_digest,
      fact_digest:canonicalDigest(completed.fact),execution,base_revision:1,source_digest:f.commit.source_digest,
      plan_sha256:completed.fact.plan_digest!,rights_digest:completed.fact.rights_digest,frame_count:90,
      fps_numerator:30,fps_denominator:1,stage_root:completed.root,roots:completed.fact.roots,files:completed.fact.files});
    const changes = new CreatedSourceChangeService({host:f.host,prepared,impacts,facts:reader,authority:projectAuthority});
    let change = await changes.prepare({meta:{idempotency_key:'d09-prepare',correlation_id:'d09-prepare'},project_id:f.projectId,
      materialization_id:mapping.prepared_source_id,base_revision:1,source_digest:f.commit.source_digest,selection_version:0,execution},'owner');
    if (planMutation) {
      // A validly rehashed but false plan, registered through the actual impact store.
      // No accepted review/approval rows are forged to exercise this refusal.
      const plan = structuredClone(impacts.planFact(change.impact_id)!.plan) as import('../../../src/host/agent-driven/created-source-ports.js').PreparedAdoptionPlanV1;
      Reflect.set(plan.native_plan,'film_sha256','f'.repeat(64));
      const planDigest = preparedAdoptionPlanDigest(plan), original = impacts.read(change.impact_id)!;
      const impact = impacts.create({impact_id:'imp_d09_false_plan',project_id:f.projectId,materialization_id:mapping.prepared_source_id,
        target_snapshot_id:plan.target_snapshot_id,base_revision:plan.base_revision,source_digest:plan.base_source_digest,
        control_revision:plan.control_revision,engine_upstream_sha:plan.engine_upstream_sha,affected_ranges:plan.affected_ranges,
        affected_consumers:original.affected_consumers,locks_checked:plan.locks_checked,rights_digest:original.rights_digest,
        native_plan_sha256:planDigest,approvals_required:['change.approve'],request_digest:canonicalDigest({case:'false-plan'}),plan,
        now:new Date(Date.parse(plan.expires_at)-900000)});
      change = {...change,impact_id:impact.impact_id,plan_sha256:planDigest};
    }
    const authority = new CreatedRunAuthority({prepared:dependencies,now:()=>clock,
      sessionGuard:({principal_id,session_ref})=>f.app.auth.isPrincipalActive({principal_id,channel:'trusted_ui',session_ref,expires_at:0})});
    const workflow = new FixedWorkflowService({repository:f.repo,adoption:authority,now:()=>clock});
    const ui = createTrustedCallerContext({principal_id:'owner',channel:'trusted_ui',source:'trusted_ui',session_ref:f.ui.principal.session_ref});
    const pkg = await workflow.publishReviewPackage({project_id:f.projectId,run_id:execution.run_id,package_id:'d09-package',kind:'sample',chapter_id:null,
      input_digest:execution.input_digest,output_digest:completed.fact.source_digest,quality_digest:canonicalDigest({case:'D09 authority fixture only'}),
      parts:(['preview','narration','subtitles','shot_summary','rights_quality'] as const).map(kind=>({kind,artifact_ref:{id:'fixture-'+kind,version:1,sha256:canonicalDigest(completed.fact)},download_ref:null})),
      source_shot_ids:['s1','s2','s3'],selection_reason:'D09 authority fixture metadata, not preview or human acceptance',
      allowed_choices:['accept','accept_and_adopt'],impact:change,step_id:execution.step_id,attempt:execution.attempt},f.owner);
    prepared.bindPackage({prepared_source_id:mapping.prepared_source_id,package_id:pkg.package_id,package_version:pkg.version,receipt_digest:canonicalDigest(pkg)});
    const request: import('../../../src/contracts/agent-driven-types.js').ReviewDecisionInput = {
      meta:{idempotency_key:'d09-approve',correlation_id:'d09-approve'},project_id:f.projectId,run_id:execution.run_id,
      package_id:pkg.package_id,package_version:pkg.version,plan_version:1,input_digest:pkg.input_digest,output_digest:pkg.output_digest,
      quality_digest:pkg.quality_digest,choice:'accept_and_adopt',impact_id:change.impact_id,plan_sha256:change.plan_sha256};
    const close = async()=>{try {await reader!.close();} finally {await f.close();}
      const {existsSync}=await import('node:fs');expect(existsSync(f.root)).toBe(false);
      console.info(JSON.stringify({case:'D09 real prepared cleanup',pid:process.pid,root:f.root,removed:true}));};
    return {...f,completed,prepared,impacts,projectAuthority,authority,workflow,request,ui,change,execution,
      readDependencies:dependencies,clockNow:()=>clock,advanceClock:(seconds:number)=>{clock+=seconds;},advanceSelection:()=>{selection++;},expire:()=>{clock=Math.ceil(Date.parse(change.expires_at)/1000);},close};
  } catch(error) {try {await reader?.close();} finally {await f.close();}
    const {existsSync}=await import('node:fs');
    console.info(JSON.stringify({case:'D09 real prepared setup failure cleanup',pid:process.pid,root:f.root,removed:!existsSync(f.root)}));
    throw error;}
}

async function d09SourceDescriptors(roots: readonly string[]): Promise<string[]> {
  const {readdir,readlink} = await import('node:fs/promises');
  const found:string[]=[];
  for (const fd of await readdir('/proc/self/fd')) {
    try {const target=await readlink('/proc/self/fd/'+fd);if(roots.some(root=>target===root||target.startsWith(root+'/')))found.push(fd+':'+target);}catch{}
  }
  return found.sort();
}

it('D09 real prepared succeeds with full plan digest, replays once and releases held source FDs', async()=>{
  const f=await d09RealFixture();
  try {
    const roots=[f.authorRoot,f.completed.root],before=await d09SourceDescriptors(roots);
    const result=await f.workflow.decideReview(f.request,f.ui);
    expect(result.approval).not.toBeNull();
    const approvals=await f.repo.transaction(tx=>tx.list('approval',{project_id:f.projectId,run_id:f.execution.run_id}));
    expect(approvals).toHaveLength(1);
    expect(approvals[0]).toMatchObject({action_digest:f.change.plan_sha256,facts_digest:f.change.plan_sha256,state:'active'});
    expect(await f.workflow.decideReview(f.request,f.ui)).toEqual(result);
    expect(await f.repo.transaction(tx=>tx.list('approval',{project_id:f.projectId,run_id:f.execution.run_id}))).toHaveLength(1);
    expect(await d09SourceDescriptors(roots)).toEqual(before);
    expect(f.host.revisions.activeCommit(f.projectId)!.revision).toBe(1);
  } finally {await f.close();}
},120000);

it.each(['plan','package','rights','selection','expiry','closure'] as const)(
  'D09 real prepared refuses changed %s without approval and releases held source FDs',async field=>{
    const f=await d09RealFixture(field==='plan');
    try {
      if(field==='package')f.request.package_version++;
      if(field==='selection')f.advanceSelection();
      if(field==='expiry')f.expire();
      if(field==='rights') {
        // Explicit durable-registry corruption fault injection: no rights mutation API
        // exists for immutable registrations. Never manufacture an accepted policy row.
        f.host.revisions.compose(db=>{db.exec('DROP TRIGGER created_local_asset_no_delete');
          db.prepare('DELETE FROM created_local_asset WHERE project_id=?').run(f.projectId);});
      }
      if(field==='closure') {
        const {CreativeService}=await import('../../../src/host/creative/creative-service.js');
        const creation=f.app.creation.forProject(f.projectId)!;
        const current=await f.repo.transaction(tx=>{const head=tx.get('intake_head',{intake_id:creation.request.intake_id})!;
          return tx.get('intake_version',{intake_id:head.intake_id,version:head.current_version})!;});
        const creative=new CreativeService({repository:f.repo,artifactAuthority:f.projectAuthority.assertArtifact,contentAuthority:f.projectAuthority.assertContent});
        await creative.putIntake({meta:{idempotency_key:'d09-change-intake',correlation_id:'d09-change-intake'},intake_id:current.intake_id,
          base_version:current.version,brief:{...current.content_json,topic:current.content_json.topic+' changed'}},f.owner);
      }
      const roots=[f.authorRoot,f.completed.root],before=await d09SourceDescriptors(roots);
      const expected = {
        plan: {code:'IMPACT_STALE',message:'Actual source, selection, native plan or rights changed'},
        // Immutable package identity is refused before acquiring prepared bytes.
        package: {code:'REVIEW_STALE',message:'The decision differs from the immutable review'},
        rights: {code:'REVISION_CONFLICT',message:'Local asset facts or bytes changed'},
        selection: {code:'IMPACT_STALE',message:'Actual source, selection, native plan or rights changed'},
        expiry: {code:'IMPACT_STALE',message:'The impact has expired'},
        closure: {code:'IMPACT_STALE',message:'Current creative input closure differs'},
      } as const;
      let failure: unknown;
      try { await f.workflow.decideReview(f.request,f.ui); } catch (error) { failure = error; }
      expect(await f.repo.transaction(tx=>tx.list('approval',{project_id:f.projectId,run_id:f.execution.run_id}))).toEqual([]);
      expect(await f.repo.transaction(tx=>tx.get('review_request',{project_id:f.projectId,run_id:f.execution.run_id,review_id:f.request.package_id})?.state)).toBe('pending');
      expect(await d09SourceDescriptors(roots)).toEqual(before);
      expect(f.host.revisions.activeCommit(f.projectId)!.revision).toBe(1);
      expect(failure).toMatchObject(expected[field]);
    } finally {await f.close();}
  },120000);

it('D09 real prepared refuses a copied transaction object even while actual proof is held',async()=>{
  const f=await d09RealFixture();
  try {
    const roots=[f.authorRoot,f.completed.root],before=await d09SourceDescriptors(roots);
    await expect(f.authority.reviewTransaction!(f.request,f.ui,(tx,digest)=>{
      const now=f.clockNow(),expires=Math.min(now+60,Math.floor(Date.parse(f.change.expires_at)/1000));
      const confirm=f.authority.registerConfirmation(tx,{project_id:f.projectId,run_id:f.execution.run_id,review_id:f.request.package_id,
        input_digest:f.request.input_digest,purpose:'change.approve',authenticated_actor:'owner',session_ref:f.ui.session_ref,
        action_digest:digest!,issued_at:now,expires_at:expires});
      const copied={...tx};
      expect(f.authority.registerApproval(copied,{project_id:f.projectId,run_id:f.execution.run_id,run_scope_digest:f.execution.run_scope_digest,
        confirmation_id:confirm.confirmation_id,plan_version:1,step_id:f.execution.step_id,attempt:f.execution.attempt,input_digest:f.request.input_digest,
        change_id:f.change.materialization_id,impact_id:f.change.impact_id,base_revision:f.change.base_revision,control_revision:f.change.control_revision,
        action_digest:digest!,facts_digest:digest!,expires_at:expires})).toBeNull();
      throw Error('rollback wrong-transaction fixture confirmation');
    })).rejects.toThrow('rollback wrong-transaction fixture confirmation');
    expect(await f.repo.transaction(tx=>tx.list('approval',{project_id:f.projectId,run_id:f.execution.run_id}))).toEqual([]);
    expect(await d09SourceDescriptors(roots)).toEqual(before);
  } finally {await f.close();}
},120000);


it('D09 canonical range and lock comparison preserves native-order plan identity', async()=>{
  const {readFileSync}=await import('node:fs');
  const {preparedAdoptionPlanFacts,preparedAdoptionPlanDigest}=await import('../../../src/host/agent-driven/created-source-ports.js');
  const {createdImpactFacts}=await import('../../../src/host/agent-driven/created-source-impact-store.js');
  const {canonicalDigest}=await import('../../../src/host/creative/digest.js');
  const vectors=JSON.parse(readFileSync('docs/parallel/lane-bridge/A-R2-20261112/golden/d09-plan-vectors.json','utf8')) as {
    cases:{expect:string;plan:import('../../../src/host/agent-driven/created-source-ports.js').PreparedAdoptionPlanV1}[]};
  const plan=structuredClone(vectors.cases.find(c=>c.expect==='accepted')!.plan);
  const ranges=[{start_frame:0,end_frame_exclusive:31,clip_id:'shot-s1'},
    {start_frame:0,end_frame_exclusive:31,clip_id:'concept-s1'},
    {start_frame:31,end_frame_exclusive:60,clip_id:'shot-s2'},
    {start_frame:60,end_frame_exclusive:90,clip_id:'shot-s3'},
    {start_frame:0,end_frame_exclusive:90,clip_id:'narration'}];
  const locks=['z','a'].map(lock_id=>({lock_id,lock_type:'edit',scope:'project',target_id:'project-1',start_frame:0,end_frame_exclusive:90}));
  Reflect.set(plan,'affected_ranges',ranges);Reflect.set(plan,'locks_checked',locks);
  const input=structuredClone(plan),canonical=preparedAdoptionPlanFacts(plan);
  const impact=createdImpactFacts({affected_ranges:ranges,locks_checked:locks,affected_consumers:[],approvals_required:[]} as unknown as
    Parameters<typeof createdImpactFacts>[0]);
  expect(canonicalDigest(impact.affected_ranges)).not.toBe(canonicalDigest(plan.affected_ranges));
  expect(canonicalDigest(impact.affected_ranges)).toBe(canonicalDigest(canonical.affected_ranges));
  expect(canonicalDigest(impact.locks_checked)).toBe(canonicalDigest(canonical.locks_checked));
  expect(preparedAdoptionPlanDigest({...plan,affected_ranges:impact.affected_ranges,locks_checked:impact.locks_checked})).toBe(preparedAdoptionPlanDigest(plan));
  expect(plan).toEqual(input);
});


it.each([false,true])('D09 final insertion rechecks expiry after approval enumeration (existing=%s)',async existing=>{
 const f=await approvalFixture();let clock=NOW;const authority=new CreatedRunAuthority({now:()=>clock});
 try{
  if(existing)expect(await f.repository.transaction(tx=>authority.registerApproval(tx,f.input))).not.toBeNull();
  const result=await f.repository.transaction(tx=>{
   const original=tx.list;
   const wrapped={...tx,list:(...args:Parameters<typeof tx.list>)=>{const rows=Reflect.apply(original,tx,args);if(args[0]==='approval')clock=NOW+601;return rows;}} as typeof tx;
   return authority.registerApproval(wrapped,f.input);
  });
  expect(result).toBeNull();
  expect(await f.repository.transaction(tx=>tx.list('approval',{project_id:'project-1',run_id:'run-1'}))).toHaveLength(existing?1:0);
 }finally{f.close();}
});

it('D09 real prepared refuses confirmation expiry during actual retained-byte verification',async()=>{
 const f=await d09RealFixture();let restore:(()=>void)|undefined;
 try{
  await expect(f.authority.reviewTransaction!(f.request,f.ui,(tx,digest)=>{
   const now=f.clockNow(),expires=now+60;
   const confirmation=f.authority.registerConfirmation(tx,{project_id:f.projectId,run_id:f.execution.run_id,review_id:f.request.package_id,
    input_digest:f.request.input_digest,purpose:'change.approve',authenticated_actor:'owner',session_ref:f.ui.session_ref,
    action_digest:digest!,issued_at:now,expires_at:expires});
   const original=f.verifier.assertCurrentForRead.bind(f.verifier);let advanced=false;
   const spy=vi.spyOn(f.verifier,'assertCurrentForRead').mockImplementation((...args)=>{original(...args);if(!advanced){advanced=true;f.advanceClock(61);}});restore=()=>spy.mockRestore();
   const result=f.authority.registerApproval(tx,{project_id:f.projectId,run_id:f.execution.run_id,run_scope_digest:f.execution.run_scope_digest,
    confirmation_id:confirmation.confirmation_id,plan_version:1,step_id:f.execution.step_id,attempt:f.execution.attempt,input_digest:f.request.input_digest,
    change_id:f.change.materialization_id,impact_id:f.change.impact_id,base_revision:f.change.base_revision,control_revision:f.change.control_revision,
    action_digest:digest!,facts_digest:digest!,expires_at:expires});
   expect(advanced).toBe(true);expect(result).toBeNull();throw Error('rollback expired confirmation');
  })).rejects.toThrow('rollback expired confirmation');
  expect(await f.repo.transaction(tx=>tx.list('approval',{project_id:f.projectId,run_id:f.execution.run_id}))).toEqual([]);
  expect(f.host.revisions.activeCommit(f.projectId)!.revision).toBe(1);
 }finally{restore?.();await f.close();}
},120000);

it('D09 real prepared retains post-commit read cleanup uncertainty and refuses normal replay',async()=>{
 const f=await d09RealFixture(),fault=new Error('injected review-proof close uncertainty');
 const original=f.verifier.release.bind(f.verifier);let injected=false;
 const spy=vi.spyOn(f.verifier,'release').mockImplementation(proof=>{original(proof);if(!injected){injected=true;throw fault;}});
 try{
  await expect(f.workflow.decideReview(f.request,f.ui)).rejects.toBeDefined();expect(injected).toBe(true);
  expect(await f.repo.transaction(tx=>tx.list('approval',{project_id:f.projectId,run_id:f.execution.run_id}))).toHaveLength(1);
  expect(await f.repo.transaction(tx=>tx.get('review_request',{project_id:f.projectId,run_id:f.execution.run_id,review_id:f.request.package_id})?.state)).toBe('accepted');
  await expect(f.workflow.decideReview(f.request,f.ui)).rejects.toMatchObject({code:'CAPABILITY_UNAVAILABLE',requires_reconciliation:true,retryable:false});
  spy.mockRestore();await expect(f.authority.close()).rejects.toMatchObject({requires_reconciliation:true});
  expect(await d09SourceDescriptors([f.authorRoot,f.completed.root])).toEqual([]);
  expect(f.host.revisions.activeCommit(f.projectId)!.revision).toBe(1);
 }finally{spy.mockRestore();await f.close();}
},120000);


it.each(['release','acquire-stage'] as const)('D09 real reader retains all resource ownership after %s cleanup fails',async mode=>{
 const f=await d09RealFixture();const {CreatedSourceFactsReader}=await import('../../../src/host/agent-driven/created-source-facts-reader.js');
 const {RetainedSourceTree}=await import('../../../src/host/agent-driven/retained-source-tree.js');
 const reader=new CreatedSourceFactsReader({...f.readDependencies,prepared:f.prepared});
 const fault=new Error('injected reader resource close uncertainty'),read={project_id:f.projectId,prepared_source_id:f.change.materialization_id,execution:f.execution};
 let restore:(()=>void)|undefined,injected=false,authorClosed=false;
 const originalTreeClose=RetainedSourceTree.prototype.close;
 try{
  if(mode==='acquire-stage'){
   const spy=vi.spyOn(RetainedSourceTree.prototype,'close').mockImplementation(function(this:InstanceType<typeof RetainedSourceTree>){
    if(this.root===f.authorRoot)authorClosed=true;
    if(this.root===f.completed.root&&!injected){injected=true;throw fault;}
    originalTreeClose.call(this);
   });restore=()=>spy.mockRestore();
   await expect(reader.acquire(read,'owner')).rejects.toMatchObject({requires_reconciliation:true});
  }else{
   const proof=await reader.acquire(read,'owner'),original=f.verifier.release.bind(f.verifier);
   const spy=vi.spyOn(f.verifier,'release').mockImplementation(value=>{if(!injected){injected=true;throw fault;}original(value);});
   const tree=vi.spyOn(RetainedSourceTree.prototype,'close').mockImplementation(function(this:InstanceType<typeof RetainedSourceTree>){if(this.root===f.authorRoot)authorClosed=true;originalTreeClose.call(this);});
   restore=()=>{spy.mockRestore();tree.mockRestore();};
   expect(()=>reader.release(proof)).toThrow();
   expect(()=>reader.assertCurrent(read,'owner',proof)).toThrow();
  }
  expect(injected).toBe(true);expect(authorClosed).toBe(true);
  expect(()=>reader.acquire(read,'owner')).toThrow();
  restore?.();restore=undefined;
  await expect(reader.close()).rejects.toMatchObject({requires_reconciliation:true});
  expect(await d09SourceDescriptors([f.authorRoot,f.completed.root])).toEqual([]);
  expect(f.host.revisions.activeCommit(f.projectId)!.revision).toBe(1);
 }finally{restore?.();try{try{await reader.close();}catch(error){
   const {PublicationCleanupError}=await import('../../../src/host/agent-driven/publication-cleanup.js');
   const leaves=(value:unknown):unknown[]=>value instanceof PublicationCleanupError?value.errors.flatMap(leaves):[value];
   if(!(error instanceof PublicationCleanupError)||leaves(error).some(value=>value!==fault))throw error;
  }}finally{await f.close();}}
},120000);


async function d09AdoptionFixture(){
 const f=await d09RealFixture();const {CreatedSourceAdoptionService}=await import('../../../src/host/agent-driven/created-source-adoption-service.js');
 const {CreatedSourceFactsReader}=await import('../../../src/host/agent-driven/created-source-facts-reader.js');
 const reader=new CreatedSourceFactsReader({...f.readDependencies,prepared:f.prepared});
 const service=new CreatedSourceAdoptionService({host:f.host,authority:f.projectAuthority,prepared:f.prepared,impacts:f.impacts,facts:reader,
  tasks:f.tasks,assets:f.registry,verifier:f.verifier,selection:f.readDependencies.selection,stageDomainRoot:f.taskRoot,privateRoot:f.root+'/adoption-publish'});
 const close=async()=>{try{await service.close();}finally{try{await reader.close();}finally{await f.close();}}};
 return {...f,reader,service,baseClose:f.close,close};
}
it('D09 real adoption service commits one actual approved native source through the project queue',async()=>{
 const f=await d09AdoptionFixture();
 try{
  const decision=await f.workflow.decideReview(f.request,f.ui);expect(decision.approval).not.toBeNull();
  const request={meta:{idempotency_key:'d09-real-apply',correlation_id:'d09-real-apply'},project_id:f.projectId,
   impact_id:f.change.impact_id,approval_id:decision.approval!.approval_id,base_revision:1,source_digest:f.commit.source_digest,execution:f.execution};
  const [first,second]=await Promise.all([f.service.apply(request,'owner'),f.service.apply(request,'owner')]);
  expect(first).toMatchObject({project_revision:2,snapshot_id:f.change.target_snapshot_id,source_digest:f.completed.fact.source_digest,replayed:false});
  expect(second).toEqual({...first,replayed:true});expect(f.host.revisions.activeCommit(f.projectId)!.revision).toBe(2);
  expect(f.host.revisions.projectTransaction(first.transaction_id)).toMatchObject({kind:'edit',state:'committed'});
  const approval=await f.repo.transaction(tx=>tx.get('approval',{project_id:f.projectId,run_id:f.execution.run_id,approval_id:request.approval_id}));
  expect(approval).toMatchObject({state:'consumed',consumed_transaction_id:first.transaction_id});expect(f.impacts.state(f.change.impact_id)).toBe('consumed');
  const {readFile}=await import('node:fs/promises');expect(await readFile(f.authorRoot+'/film.html')).toEqual(await readFile(f.completed.root+'/film.html'));
  const {OpenFilmEngineAdapter}=await import('../../../src/adapters/openfilm/openfilm-engine-adapter.js');
  const {createPinnedOpenFilmUpstream}=await import('../../../src/adapters/openfilm/openfilm-upstream.js');
  const {vendorRoot}=await import('./helpers/created-project-fixture.js');
  const geometry=f.app.creation.sourceFact(f.projectId,first.snapshot_id)!;
  const projection=await new OpenFilmEngineAdapter(await createPinnedOpenFilmUpstream(vendorRoot)).inspectSnapshot({root:f.host.snapshots.snapshotRoot(f.projectId,first.snapshot_id)+'/source',roots:geometry.roots,subtitles:geometry.subtitles},first.source_digest,{projectId:f.projectId,correlationId:'d10-diagnostic',signal:AbortSignal.timeout(20000)});
  console.info(JSON.stringify({case:'D10 committed projection diagnostic',problems:projection.problems,frames:projection.frame_count,expected_frames:geometry.frame_count,fps:projection.fps,expected_fps:geometry.fps}));
  const snapshot=await f.app.committedSnapshots.readerForTransaction(f.projectId,first.transaction_id,'owner').readSnapshot({project_id:f.projectId,snapshot_id:first.snapshot_id,source_digest:first.source_digest});
  expect(snapshot).toMatchObject({project_id:f.projectId,snapshot_id:first.snapshot_id,source_digest:first.source_digest});
  await expect(f.service.apply({...request,base_revision:2},'owner')).rejects.toBeDefined();
  expect(f.host.revisions.activeCommit(f.projectId)!.revision).toBe(2);
  // Corruption injection in the owned temporary DB: native metadata alone must not
  // activate the committed-producer read path, even with the same actual film bytes.
  f.host.revisions.compose(db=>{
   const trigger=db.prepare("SELECT sql FROM sqlite_master WHERE type='trigger' AND name='created_adopted_source_fact_no_delete'").get()!;
   db.exec('DROP TRIGGER created_adopted_source_fact_no_delete');
   try{db.prepare('DELETE FROM created_adopted_source_fact WHERE project_id=? AND snapshot_id=?').run(f.projectId,first.snapshot_id);}finally{db.exec(String(trigger.sql));}
  });
  const {CreatedSourceAdoptionStore}=await import('../../../src/host/agent-driven/created-source-adoption-store.js');
  expect(new CreatedSourceAdoptionStore(f.host.revisions).sourceFact(f.projectId,first.snapshot_id)).toBeUndefined();
  await expect(f.app.committedSnapshots.readerForTransaction(f.projectId,first.transaction_id,'owner').readSnapshot({project_id:f.projectId,snapshot_id:first.snapshot_id,source_digest:first.source_digest})).rejects.toMatchObject({code:'REVISION_CONFLICT'});
  expect(f.host.revisions.activeCommit(f.projectId)!.revision).toBe(2);
 }finally{await f.close();}
},120000);
it.each(['missing approval','changed selection'] as const)('D09 real adoption service refuses %s before starting publication',async mode=>{
 const f=await d09AdoptionFixture();
 try{
  const decision=mode==='missing approval'?undefined:await f.workflow.decideReview(f.request,f.ui);
  if(mode==='changed selection')f.advanceSelection();
  const request={meta:{idempotency_key:'d09-refuse-apply',correlation_id:'d09-refuse-apply'},project_id:f.projectId,
   impact_id:f.change.impact_id,approval_id:decision?.approval?.approval_id??'approval-missing',base_revision:1,source_digest:f.commit.source_digest,execution:f.execution};
  await expect(f.service.apply(request,'owner')).rejects.toBeDefined();
  expect(f.host.revisions.activeCommit(f.projectId)!.revision).toBe(1);expect(f.impacts.state(f.change.impact_id)).toBe('active');
  expect(f.host.revisions.compose(db=>db.prepare('SELECT count(*) AS n FROM created_adoption_fact').get()?.n)).toBe(0);
  const {readFile}=await import('node:fs/promises');expect(await readFile(f.authorRoot+'/film.html')).toEqual(f.authorBytes);
 }finally{await f.close();}
},120000);


it('D09 real adoption service preserves acquire cleanup uncertainty through service close',async()=>{
 const f=await d09AdoptionFixture(),fault=new Error('injected adoption reader stage close uncertainty');
 const {RetainedSourceTree}=await import('../../../src/host/agent-driven/retained-source-tree.js');
 const {PublicationCleanupError}=await import('../../../src/host/agent-driven/publication-cleanup.js');
 const original=RetainedSourceTree.prototype.close;let injected=false;
 const spy=vi.spyOn(RetainedSourceTree.prototype,'close').mockImplementation(function(this:InstanceType<typeof RetainedSourceTree>){
  if(this.root===f.completed.root&&!injected){injected=true;throw fault;}original.call(this);
 });
 const flatten=(value:unknown):unknown[]=>value instanceof PublicationCleanupError?value.errors.flatMap(flatten):[value];
 const settle=async(close:()=>Promise<void>)=>{try{await close();}catch(error){if(!(error instanceof PublicationCleanupError)||flatten(error).some(value=>value!==fault))throw error;}};
 try{
  const request={meta:{idempotency_key:'d10-acquire-cleanup',correlation_id:'d10-acquire-cleanup'},project_id:f.projectId,
   impact_id:f.change.impact_id,approval_id:'approval-unneeded-before-guard',base_revision:1,source_digest:f.commit.source_digest,execution:f.execution};
  await expect(f.service.apply(request,'owner')).rejects.toBeInstanceOf(PublicationCleanupError);expect(injected).toBe(true);
  spy.mockRestore();await expect(f.service.apply(request,'owner')).rejects.toMatchObject({requires_reconciliation:true});
  await expect(f.service.close()).rejects.toBeInstanceOf(PublicationCleanupError);
  expect(f.host.revisions.activeCommit(f.projectId)!.revision).toBe(1);
 }finally{spy.mockRestore();try{await settle(()=>f.service.close());}finally{try{await settle(()=>f.reader.close());}finally{await f.baseClose();}}}
},120000);

it('D09 real overlapping replay cannot bypass a cleanup failure recorded after its first await',async()=>{
 const f=await d09RealFixture(),fault=new Error('injected overlapping review release uncertainty');
 const {FixedWorkflowService}=await import('../../../src/host/creative/fixed-workflow-service.js');
 const {PublicationCleanupError}=await import('../../../src/host/agent-driven/publication-cleanup.js');
 type Outcome={value:unknown;error:unknown};const observe=(work:Promise<unknown>):Promise<Outcome>=>work.then(value=>({value,error:undefined}),error=>({value:undefined,error}));
 let second:Promise<Outcome>|undefined,queued=false,started!:()=>void;
 const secondStarted=new Promise<void>(resolve=>{started=resolve;});
 const adoption={registerConfirmation:f.authority.registerConfirmation.bind(f.authority),registerApproval:f.authority.registerApproval.bind(f.authority),
  reviewTransaction:<T>(input:Parameters<NonNullable<typeof f.authority.reviewTransaction>>[0],caller:Parameters<NonNullable<typeof f.authority.reviewTransaction>>[1],
   work:(tx:import('../../../src/host/creative/product-repository.js').ProductTransaction,digest:string|null)=>T):Promise<T>=>
   f.authority.reviewTransaction!(input,caller,(tx,digest)=>{
    const result=work(tx,digest);
    if(!queued&&digest!==null){queued=true;queueMicrotask(()=>{second=observe(workflow.decideReview(f.request,f.ui));started();});}
    return result;
   })};
 const workflow=new FixedWorkflowService({repository:f.repo,adoption,now:f.clockNow});
 const original=f.verifier.release.bind(f.verifier);let injected=false;
 const spy=vi.spyOn(f.verifier,'release').mockImplementation(proof=>{original(proof);if(!injected){injected=true;throw fault;}});
 const leaves=(value:unknown):unknown[]=>value instanceof PublicationCleanupError?value.errors.flatMap(leaves):[value];
 try{
  const first=await observe(workflow.decideReview(f.request,f.ui));expect(queued).toBe(true);await secondStarted;const replay=await second!;
  expect(injected).toBe(true);expect(first.error).toBeInstanceOf(PublicationCleanupError);
  expect(replay.error).toMatchObject({code:'CAPABILITY_UNAVAILABLE',requires_reconciliation:true,retryable:false});
  expect(replay.value).toBeUndefined();
  expect(await f.repo.transaction(tx=>tx.list('approval',{project_id:f.projectId,run_id:f.execution.run_id}))).toHaveLength(1);
  expect(f.host.revisions.activeCommit(f.projectId)!.revision).toBe(1);
 }finally{spy.mockRestore();try{try{await f.authority.close();}catch(error){if(!(error instanceof PublicationCleanupError)||leaves(error).some(value=>value!==fault))throw error;}}finally{await f.close();}}
},120000);
