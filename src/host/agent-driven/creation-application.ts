import {personalPreviewProfile} from './personal-preview-profile.js';
import {personalLocalUse} from './personal-use-policy.js';
import {personalDeliveryRoot} from './personal-delivery-root.js';
import {enablePersonalTemplateSchema,enableResearchTemplateSchema,enableResearchTemplateV2Schema} from './agent-schema.js';
import {enableNl013FeedbackSchema} from './nl013-feedback-store.js';
import {CommittedChapterFacts} from './nl013-chapter-facts.js';
import {Nl013FeedbackService} from './nl013-feedback-service.js';
import {CreatedDeliveryHttp} from './created-delivery-http.js';
import {DeliveryAttachmentService,ATTACHMENT_REF_PREFIX} from '../delivery/delivery-attachment.js';
import {PersonalCapabilities} from './personal-capabilities.js';
import {CreatedRenderProcessor} from './created-render-processor.js';
import {createdMediaProcessor} from './created-media-processor.js';
import {CreatedPreviewWorker} from './created-preview-worker.js';
import {CreatedPreviewBindings} from './created-preview-bindings.js';
import {canonicalDigest,canonicalJson} from '../creative/digest.js';
import {validateNativeEntry} from '../../contracts/owned-projects.js';
import {CreatedWorkbenchService} from './created-workbench-service.js';
import {CreatedWorkbenchHttp} from './created-workbench-http.js';
import {CreatedNativeWorkspaceService,type PreparedNativeWorkspace} from './created-native-workspace.js';
import {CreatedNativeObservation} from './created-native-observation.js';
import {CreatedSourceApplication} from './created-source-application.js';
import type {ProductRepository,TrustedAdoptionAuthority} from '../creative/product-repository.js';
import {createHash,randomUUID} from 'node:crypto';
import {rm} from 'node:fs/promises';
import {resolve} from 'node:path';
import type {IncomingMessage,ServerResponse} from 'node:http';
import {WorkbenchSessionService} from './workbench-session.js';
import type {Instance,HealthRead,TaskPrepare} from '../../contracts/agent-driven-types.js';
import type {NarralensHost,AgentHostApplication} from '../server.js';
import {CreativeService} from '../creative/creative-service.js';
import {ProjectCreationStore} from '../projects/project-creation-store.js';
import {ProjectCreationService,type CreationServiceDeps} from '../projects/project-creation-service.js';
import {CreationSourceVerifier} from '../projects/creation-source-verifier.js';
import {ProductSqliteRepository} from './product-sqlite-repository.js';
import {ScopedAgentAuth,type AgentPrincipal,type AgentChannel} from './scoped-auth.js';
import {ApplicationDispatcher,creativeHandlers} from './application-dispatcher.js';
import {AssetInventory} from './asset-inventory.js';
import {LocalAssetHttp} from './local-asset-http.js';
import {ReviewMediaHttp} from './review-media-http.js';
import {PreparedReviewMediaReaderImpl} from '../render/preview-prepared-source.js';
import {CreatedRunFacts} from './created-run-facts.js';
import {CreatedRunAuthority} from './created-run-authority.js';
import {CreatedTaskApplication} from './created-task-application.js';
import {CreatedTaskGate} from './created-task-gate.js';
import {CreatedRenderSettlement} from './created-render-settlement.js';
import {CreatedDraftTaskProcessor} from './created-draft-processor.js';
import {PreparedDraftVerifier} from './prepared-draft-verifier.js';
import {PersistentJobStore} from '../persistent-job-store.js';
import {FixedWorkflowService} from '../creative/fixed-workflow-service.js';
import {createTrustedCallerContext,ProductError,type TrustedCallerContext} from '../creative/trusted-context.js';
import {CreativeProjectAuthority} from './creative-project-authority.js';
import {ProjectContextService,type ProjectJobReceiptPort} from './project-context-service.js';
import {LocalAssetRegistry,type LocalAssetRegistryOptions} from './local-asset-registry.js';
import {prepareNarrationCandidate,narrationCandidateRefusal,narrationCandidateReason,readNarrationCandidateStatus,NarrationCandidateRefused,type NarrationCandidateReason} from '../media/narration-candidate.js';
import {freezeAdoptedProjectCover,projectCoverBinding} from '../media/project-cover-adoption.js';
import {readFrozenProjectCover} from '../media/project-cover-freeze.js';
import {CreatedCoverCandidateProcessor} from '../media/project-cover-candidate-producer.js';
import {readTaskFrozenCover,resolveCoverRoots,type CoverRoots} from '../media/project-cover-runtime.js';
import {isCoverCandidateProduction} from '../media/project-cover-production.js';
import {COVER_PRODUCER_STAGE_ID} from '../media/project-cover-producer-authority.js';
import {
 coverCandidateDescriptor,
 openCoverCandidateMediaForSession,
 readCoverCandidateFacts,
 type CoverCandidateCurrentRunPort,
 type CoverCandidateMediaHandle,
} from '../media/project-cover-candidate-read.js';
import {
 createCoverDecisionGuard,
 createCoverPackagingAuthority,
 openPersonalCoverCandidateMedia,
 readPersonalCoverCandidateFacts,
 requestPersonalCoverPackage,
 freezePersonalCoverBinding,
 type CoverPackagingPorts,
} from './cover-packaging-capability.js';
import {COVER_CANDIDATE_REF_PREFIX,type CoverCandidateDescriptorV1} from '../../contracts/cover-candidate.js';
import type {DraqivaNarrationConfig} from '../media/draqiva-narration.js';
import {NarrationProviderError} from '../media/narration-provider.js';
import {CommittedSnapshotAuthority} from './committed-snapshot-authority.js';
import {buildCoverSupplementClosure} from './cover-supplement-closure.js';
import {snapshotIdFor} from '../projects/snapshot-store.js';
import {OPENFILM_UPSTREAM_SHA} from '../engine/engine-binding-store.js';
import {AgentRouteError,type WorkflowRouteDispatch} from './agent-http-router.js';
import {isWorkflowRouteOperation,validateWorkflowRouteInput,validateWorkflowRouteOutput} from '../../contracts/workflow-route-contract.js';
import {WorkflowTemplateStore} from '../creative/workflow-template-store.js';
import {agentErrorCode} from './agent-error-alias.js';
import {readCreatorHandoffNote} from '../delivery/creator-handoff.js';
import {resolveDeliveryTitleBinding} from '../delivery/delivery-title-binding.js';
import {
  agentRoutes,
  validateAgentRouteInput,
  validateAgentRouteOutput,
  validateAgentDefinition,
  type AgentRouteId,
} from '../../contracts/agent-driven-validator.js';
import {
  StudioAccessError,
  type NativeStudioUiGrantV1,
  type NativeStudioUiInvokeInput,
  type NativeStudioUiInvokeResult,
  type NativeStudioUiSurface,
} from '../m5/controlled-studio-access.js';
import registry from '../../../contracts/agent-driven-a.registry.json' with { type: 'json' };
import workbenchUiRegistry from '../../../contracts/agent-workbench-ui-v1.registry.json' with { type: 'json' };

const STATUS=new Map(registry.errorMapping.map(row=>[row.code,row.http_status]));
/** The independent UI delegate never outlives its parent session, and never longer
 * than the eight hours the gateway's own UI cookie lives. */
const UI_MAX_LIFETIME_MS=8*60*60*1000;

export interface CreationApplicationOptions {
  /** Operator opt-in; no request body may enable a wider workflow. */
  readonly enableResearchProfile?:boolean;
  /** Operator opt-in for the additive research v2 schema migration. It never
   * authorises a v2 Run: the shipped registry still resolves research to v1. */
  readonly enableResearchProfileV2?:boolean;
  readonly createdRoot: string;
  readonly vendorRoot: string;
  readonly nativeWorkspaceRoot?: string;
  readonly taskRoot?: string;
  readonly nativeStage?: { readonly width: number; readonly height: number };
  /** Private object domain shared by the real preview producer and media reader. */
  readonly reviewMediaObjectRoot?: string;
  /** Host/operator-only local media storage, independent of the control database. */
  readonly deliveryRoot?:string;
  readonly worker?: Pick<CreationServiceDeps,'leaseMs'|'pollMs'|'boundary'>;
  readonly instance?: () => Instance;
  /** Cheap lifecycle identity; querying it never recomputes capability readiness. */
  readonly instanceGeneration?:()=>number;
  readonly health?: () => HealthRead;
  readonly workbench?: { readonly principalId: string; readonly operatorSecret: string };
  readonly localAssets?: Omit<LocalAssetRegistryOptions,'projectsRoot'|'snapshotsRoot'>;
  /** Host-only private root of the compiled cover candidates. It is the root the
   * candidates were compiled into and the root the frozen cover is read back from.
   * Absent means the Host has no candidate root: no cover can be frozen and the old
   * chain delivers. */
  readonly coverCandidateRoot?: string;
  /** Host-only stable READ root of the cover media. It is an independent
   * configuration: the Host reads the candidate set and the frozen cover media from
   * it, and it does NOT move when the Host stops issuing new bindings. Absent means
   * the read root is the candidate root, or the default private root next to the
   * created root. */
  readonly coverCandidateReadRoot?: string;
  /** Whether this Host may DERIVE new cover bindings. `false` stops the issuing
   * only: the read root is untouched, so an old Job, its summary and its frozen
   * media keep reading back exactly as they were frozen. Absent means the Host may
   * issue. */
  readonly coverIssuingEnabled?: boolean;
  /** Host-only switch of the COVER CANDIDATE PRODUCTION. `false` stops the production
   * only: a new request commits NOTHING, and the old receipts, the old candidate sets
   * and the old review packages stay readable. Absent means the Host may produce. */
  readonly coverCandidateProductionEnabled?: boolean;
  /** Host-only narration provider configuration. Absent means the narration candidate
   * operation stays unavailable: no request may name a service, a voice or a path. */
  readonly narration?: {
    readonly baseUrl: string;
    readonly voiceId: string;
    readonly authorizationPurpose: string;
    readonly modelRevision: string;
    /** Private labour directory for attempts. Defaults to `createdRoot + '-narration-attempts'`. */
    readonly attemptRoot?: string;
    /** The bounded wait of one call. An unsettled task answers `pending` instead. */
    readonly waitBudgetMs?: number;
    readonly pollIntervalMs?: number;
  };
}

/** A narration refusal that carries the Host's own safe reason, and — only where the
 * durable record proves a known terminal state or a changed binding — the Host-minted
 * successor work unit for an explicitly confirmed new attempt. */
class NarrationCandidateRouteError extends AgentRouteError{
  constructor(code:AgentRouteError['code'],readonly narrationReason:NarrationCandidateReason,readonly narrationSuccessor:string|null){super(code);}
}

/** What each safe reason tells the operator. No upstream text, no path, no narration. */
const NARRATION_REASON_TEXT:Readonly<Record<NarrationCandidateReason,string>>=Object.freeze({
  operation_not_configured:'Host 没有配置配音服务或本地素材根目录，本次没有提交任何请求。',
  // Every reason below may be observed while a task is already recorded, so none of them
  // claims that nothing exists: they say what this call did not obtain.
  service_unreachable:'配置的配音服务当前无法使用：当前未取得候选。',
  authorization_or_binding_refused:'声档授权或绑定与记录不一致：当前未取得候选。',
  recorded_task_terminal:'已记录的上游任务处于明确终态：本次没有产生候选。',
  recorded_task_unqueryable:'已记录的上游任务当前查不到：当前未取得候选，这不等于任务已失败。',
  recorded_request_conflict:'这个工作键已属于另一份请求：本次没有提交，也没有产生候选。',
  candidate_publication_refused:'候选产物未能写入受控素材目录：任务已提交，但当前没有发布候选。',
  request_refused:'这次请求被 Host 拒绝：当前未取得候选。',
  ledger_unavailable:'提交账本暂时无法回答：当前未取得候选，也没有发出第二次提交。',
  outcome_unknown:'这次提交的结果不明：不会为同一工作键发出第二次提交。',
});

/** The public message of a narration refusal: a closed reason token the workbench can
 * read, the Host-minted successor when one exists, and one safe sentence. */
function narrationCandidateMessage(reason:NarrationCandidateReason,successor:string|null):string{
  const head=`[narration_reason=${reason}]${successor===null?'':`[narration_successor=${successor}]`}`;
  const message=`${head} ${NARRATION_REASON_TEXT[reason]}`;
  return message.length<=400?message:message.slice(0,400);
}

/** A principal that may carry the gateway's own current-session check.
 *
 * The check is an in-process callback of the trusted UI gateway, never a field of a
 * request body and never a second authorization: it re-proves the SAME session the
 * gateway proved when it admitted the call. */
type SessionAwarePrincipal=AgentPrincipal&{readonly assert_session_current?:()=>void};
/** The session check of the caller, or undefined when the call did not come through
 * the trusted UI gateway. */
function sessionCheckOf(principal:AgentPrincipal):(()=>void)|undefined{
  return (principal as SessionAwarePrincipal).assert_session_current;
}

/** Actual Host composition for the first creation chain, not an alternate server.
 * Remaining workflow/context/render producers stay explicitly unavailable until wired.
 * Credential provisioning remains Host-only; this class exposes no credential HTTP route. */
export class CreationApplication implements AgentHostApplication {
  readonly auth:ScopedAgentAuth;
  readonly workbenchSessions:WorkbenchSessionService|null;
  readonly dispatcher:ApplicationDispatcher;
  readonly creation:ProjectCreationStore;
  readonly committedSnapshots:CommittedSnapshotAuthority;
  readonly localAssets:LocalAssetRegistry|null;
  readonly nativeWorkspaces:CreatedNativeWorkspaceService;
  readonly nativeObservation:CreatedNativeObservation;
  readonly createdWorkbench:CreatedWorkbenchService;
  readonly #workbenchRead:CreatedWorkbenchHttp;
  readonly #inventory:AssetInventory|null;
  readonly #localAssetsHttp:LocalAssetHttp|null;
  readonly #reviewMedia:ReviewMediaHttp;
  readonly #deliveryHttp:CreatedDeliveryHttp;
  /** The attachments of a published delivery. It exists only with the real render
   * producer, because the delivery reader it reads through is that producer's own. */
  #attachments:DeliveryAttachmentService|null=null;
  #tasks:CreatedTaskApplication|null=null;
  #source:CreatedSourceApplication|null=null;
  #previews:CreatedPreviewWorker|null=null;
  #render:CreatedRenderProcessor|null=null;
  #capabilities:PersonalCapabilities|null=null;
  readonly #runAuthority:CreatedRunAuthority;
  readonly #authority:CreativeProjectAuthority;
  /**
   * The creative store the workflow writes its runs, plans and confirmations to.
   *
   * It is the store a delivery's own run is bound in, so it is where the title of that
   * run is proved from — never from the intake's current head.
   */
  readonly #workflowRepository:ProductRepository;
  /**
   * The NL-013 D-06 chapter feedback service.
   *
   * It is assembled at start-up over the SAME database and the SAME committed snapshot
   * authority every other creative operation uses: the feedback facts are project
   * facts, not a second store and not a second authority.
   */
  readonly #feedback:Nl013FeedbackService;
  /** Host start-up narration configuration, or null when the operation stays unavailable. */
  readonly #narration:{readonly config:DraqivaNarrationConfig;readonly attemptRoot:string;readonly sourceRoot:string;readonly waitBudgetMs?:number;readonly pollIntervalMs?:number}|null;
  readonly #nativeRefs=new WeakMap<PreparedNativeWorkspace,Map<string,string>>();
  #closing:Promise<void>|undefined;
  readonly worker:ProjectCreationService;
  readonly #host:NarralensHost;
  readonly #options:CreationApplicationOptions;
  /** The cover roots of this Host: one stable read root and one issuing permission. */
  readonly #coverRoots:CoverRoots;
  /**
   * THE PERSONAL COVER PACKAGING CAPABILITY of this Host, or null when this Host has no
   * local material registry.
   *
   * Without the registry there is no resolver, and without the resolver there is no
   * candidate production and therefore no personal cover package at all. The capability
   * is never faked: a Host without it answers the operation as unavailable.
   */
  readonly #coverPackaging:CoverPackagingPorts|null;
  /** The workflow service of this Host: the one publication and decision authority. */
  readonly #workflowService:FixedWorkflowService;
  /** The workflow service's OWN current-run rule, as a port for the cover read side.
   * It is a port and not a second run pointer: the read side never grows its own. */
  readonly #coverCurrentRun:CoverCandidateCurrentRunPort;
  readonly workflowRoute?:WorkflowRouteDispatch;
  #hostGeneration():number{return this.#options.instanceGeneration?.()??this.#options.instance?.().generation??1;}
  /**
   * The identity the feedback service sees.
   *
   * It is the server-authenticated principal, never a field of the request body: the
   * actor and the channel of a feedback are the ones the session proved.
   */
  #feedbackPrincipal(principal:AgentPrincipal):{principal_id:string;channel:string;session_ref?:string}{
   return {principal_id:principal.principal_id,channel:principal.channel,
    ...(principal.session_ref===undefined?{}:{session_ref:principal.session_ref})};
  }
 constructor(host:NarralensHost,options:CreationApplicationOptions){
  this.#host=host;this.#options=options;
  // The cover roots are resolved ONCE: the read root is a stable configuration and the
  // issuing permission is separate, so stopping the issuing never moves a read.
  this.#coverRoots=resolveCoverRoots({cover_candidate_root:options.coverCandidateRoot,
   cover_candidate_read_root:options.coverCandidateReadRoot,cover_issuing_enabled:options.coverIssuingEnabled,
   cover_candidate_production_enabled:options.coverCandidateProductionEnabled,
   created_root:options.createdRoot});
  const cookieName=options.instance?'narralens_a_'+createHash('sha256').update(options.instance().instance_id).digest('hex').slice(0,24):'narralens_a_session';
  this.auth=new ScopedAgentAuth(()=>host.origin,Date.now,cookieName,{requireUiReadProof:!!options.workbench});
  this.workbenchSessions=options.workbench?new WorkbenchSessionService(this.auth,()=>host.origin,options.workbench.principalId,options.workbench.operatorSecret):null;
  const verifier=new CreationSourceVerifier(host.snapshots,options.vendorRoot,options.createdRoot);
  this.creation=new ProjectCreationStore(host.revisions,()=>new Date(),verifier,options.enableResearchProfile===true);
  host.projectResolver.attachCreatedProjects(this.creation,options.createdRoot);
  this.committedSnapshots=new CommittedSnapshotAuthority(host.revisions,host.snapshots,this.creation,options.vendorRoot);
  this.nativeWorkspaces=new CreatedNativeWorkspaceService(host.revisions,this.creation,this.committedSnapshots,{root:options.nativeWorkspaceRoot??options.createdRoot+'-native-workspaces',protectedRoots:[options.createdRoot,host.snapshots.projectRoot(''),options.vendorRoot,...(host.nativeStudioRuntimeRoot?[host.nativeStudioRuntimeRoot]:[])]});
  this.nativeObservation=new CreatedNativeObservation({host,creation:this.creation,authority:this.committedSnapshots,workspaces:this.nativeWorkspaces,privateRoot:options.createdRoot+'-native-proof-cache',currentHostGeneration:()=>this.#hostGeneration()});
  this.createdWorkbench=new CreatedWorkbenchService(host,this.creation,this.nativeObservation.service);
  this.#workbenchRead=new CreatedWorkbenchHttp(this.auth,()=>host.origin,this.createdWorkbench,async(projectId,principal)=>this.#openNative(projectId,principal),async principal=>{
   const caller=createTrustedCallerContext({principal_id:principal.principal_id,channel:'trusted_ui',source:'trusted_ui',session_ref:principal.session_ref});
   const ids=this.createdWorkbench.pendingIntakeIds(caller),intakes=[];
   for(const id of ids.slice(0,16))intakes.push(await this.dispatcher.invoke('intake.read',{intake_id:id},principal));
   return {format:'narralens.pending-intakes@1',intakes,has_more:ids.length>16};
  });
  this.localAssets=options.localAssets?new LocalAssetRegistry(host.revisions,this.creation,{...options.localAssets,projectsRoot:options.createdRoot,snapshotsRoot:host.snapshots.projectRoot('')}):null;
  // The adjunct local-material transport. It exists only when the Host configured a
  // source root; without one there is nothing to list, to register or to read.
  this.#inventory=this.localAssets?new AssetInventory({registry:this.localAssets}):null;
  this.#localAssetsHttp=this.#inventory?new LocalAssetHttp(this.auth,()=>host.origin,this.#inventory):null;
  const authority=new CreativeProjectAuthority(this.creation);
  this.#authority=authority;
  // The narration candidate operation exists only with BOTH a Host-configured provider
  // and a configured local-asset source root to publish into. Neither can come from a
  // request.
  this.#narration=options.narration&&options.localAssets?{
   config:{base_url:options.narration.baseUrl,voice_id:options.narration.voiceId,authorization_purpose:options.narration.authorizationPurpose,model_revision:options.narration.modelRevision},
   attemptRoot:options.narration.attemptRoot??options.createdRoot+'-narration-attempts',
   sourceRoot:options.localAssets.sourceRoot,
   ...(options.narration.waitBudgetMs===undefined?{}:{waitBudgetMs:options.narration.waitBudgetMs}),
   ...(options.narration.pollIntervalMs===undefined?{}:{pollIntervalMs:options.narration.pollIntervalMs}),
  }:null;
  this.worker=new ProjectCreationService({store:this.creation,coordinator:host.coordinator,snapshots:host.snapshots,verifier,createdRoot:options.createdRoot,...options.worker});
  const repository=new ProductSqliteRepository(host.revisions);
  this.#workflowRepository=repository;
  // THE PERSONAL COVER PACKAGING CAPABILITY. Every port is a REAL authority of this
  // Host: the real repository, the real project authority, the real revision store, the
  // real creation store, the real committed snapshot authority and the real local asset
  // registry. Nothing here is a row read and nothing is derived from a request.
  const coverPackaging:CoverPackagingPorts|null=this.localAssets?{
   repository,authority,revisions:host.revisions,creation:this.creation,native:this.committedSnapshots,
   resolver:this.localAssets,
   // THE WRITE ROOT IS THE EXPLICITLY AUTHORISED ONE and never the read root.
   private_candidate_root:this.#coverRoots.write_root,
   private_candidate_roots:this.#coverRoots.read_roots,
   may_produce:this.#coverRoots.may_produce,may_issue:this.#coverRoots.may_issue}:null;
  this.#coverPackaging=coverPackaging;
  if(this.localAssets)host.revisions.compose(db=>enablePersonalTemplateSchema(db,host.revisions.databasePath));
  if(options.enableResearchProfile)host.revisions.compose(db=>enableResearchTemplateSchema(db,host.revisions.databasePath));
  if(options.enableResearchProfile&&options.enableResearchProfileV2)host.revisions.compose(db=>enableResearchTemplateV2Schema(db,host.revisions.databasePath));
  // NL-013 D-06 · the feedback namespace of the SAME database. It is additive and
  // separate from the frozen `cp_a0_*` one, so the CP-A0 fingerprint does not move and
  // the base / personal / research receipts keep verifying. The extension is
  // idempotent, and a database that carries the namespace without a verifiable receipt
  // is refused rather than repaired.
  host.revisions.compose(db=>enableNl013FeedbackSchema(db));
  const chapterFacts=new CommittedChapterFacts({repository,revisions:host.revisions,snapshots:this.committedSnapshots});
  const feedback=new Nl013FeedbackService({
   repository,
   revisions:host.revisions,
   facts:chapterFacts,
   // The owner guard runs before any resource is looked up: a caller that does not own
   // the project learns nothing about it, not even whether it exists.
   assertOwner:(projectId,principalId)=>authority.assertOwner(projectId,principalId),
   // The session port of the composition. The feedback writes prove the session again
   // at their write boundary and before a replay is answered: the session that arrived
   // is not the session that writes.
   assertSessionCurrent:(who)=>{if(!this.auth.isPrincipalActive({principal_id:who.principal_id,channel:who.channel as AgentChannel,session_ref:who.session_ref??'',expires_at:0}))throw new ProductError('UNAUTHORIZED','The session that asked for this has ended');},
  });
  this.#feedback=feedback;
  // The facts are the real ones: the active commit, the control revision, the CURRENT
  // creative closure and the registered capability manifest. A missing or malformed
  // capability manifest is not a capability, so a run stays unavailable.
  const facts=new CreatedRunFacts({revisions:host.revisions,creation:this.creation,repository,capabilities:()=>this.#capabilities?.descriptors()??[],capabilityReadiness:()=>this.productionReadiness(),...(this.#inventory?{inventory:this.#inventory}:{})});
  // The trusted confirmation is bound to a real trusted UI session. The guard re-checks
  // the STORED session lifetime; the probe's own expiry field is not part of that check.
  const sessionGuard=({principal_id,session_ref}:{principal_id:string;session_ref:string})=>this.auth.isPrincipalActive({principal_id,channel:'trusted_ui',session_ref,expires_at:0});
  let runAuthority:CreatedRunAuthority|undefined;
  const requireAuthority=()=>{if(!runAuthority)throw new ProductError('CAPABILITY_UNAVAILABLE','The review authority is not assembled');return runAuthority;};
  const reviewTransaction:NonNullable<TrustedAdoptionAuthority['reviewTransaction']>=(input,caller,work)=>{const actual=requireAuthority();if(!actual.reviewTransaction)throw new ProductError('CAPABILITY_UNAVAILABLE','Prepared review is unavailable');return actual.reviewTransaction(input,caller,work);};
  // Resolve the constructor cycle only. No call is admitted before the real
  // TaskStore/verifier-backed authority below has been assembled.
  const adoption:TrustedAdoptionAuthority={
   registerConfirmation:(tx,input)=>requireAuthority().registerConfirmation(tx,input),
   registerApproval:(tx,input)=>requireAuthority().registerApproval(tx,input),
   ...(this.localAssets?{reviewTransaction}:{}),
  };
  const routeTemplates = this.localAssets ? new WorkflowTemplateStore(host.revisions) : undefined;
  // The settlement authority of the ORIGINAL job database. It is assembled before the
  // workflow and the task chain, so the private tables exist before the first render.
  const renderSettlement=new CreatedRenderSettlement(host.revisions);
  const workflow=new FixedWorkflowService({repository,facts,adoption,researchEnabled:options.enableResearchProfile===true,
   ...(routeTemplates ? {routeTemplates} : {}),
   // THE COVER DECISION GUARD. A cover decision is a decision about ONE cover candidate
   // inside a package, so it is verified before it is written, and it fails closed: a
   // cover decision without this guard is not written at all. The guard serves both
   // chains and decides which one applies from the run's OWN records.
   ...(coverPackaging ? {reviewDecisionGuard:createCoverDecisionGuard(coverPackaging)} : {}),
   // THE COVER PACKAGING AUTHORITY. The dedicated gate-neutral publication seam asks it
   // before it writes anything, so a personal cover package exists only when the Host's
   // own authority proved the personal facts.
   ...(coverPackaging ? {coverPackaging:createCoverPackagingAuthority(coverPackaging)} : {}),
   readTaskFailureReason:(projectId,jobId)=>{
    const job=host.revisions.readJob(jobId);
    if(job?.project_id!==projectId || (job.state!=='failed' && job.state!=='attention'))return undefined;
    return /^[A-Z][A-Z0-9_]{0,63}$/.test(job.terminal_reason) ? job.terminal_reason : undefined;
   },
   observePreparation:(project,run,step,attempt,state)=>this.#previews?.observe(project,run,step,attempt,state)??null,
   readUnsettledRenderStep:(projectId,runId)=>renderSettlement.unsettledStep(projectId,runId)});
  this.#workflowService=workflow;
  // The cover candidate read side asks the workflow service which run is the current
  // one. The rule stays the workflow service's own; this side only asks.
  this.#coverCurrentRun=(tx,project_id,caller)=>workflow.readCurrentRunInTransaction(tx,project_id,caller);
  // The created-task chain is assembled over the ORIGINAL database. It is activated
  // only with the local material registry, because the real preparation proof needs
  // the registered bytes; without them the chain stays unavailable.
  const taskRoot=options.taskRoot??options.createdRoot+'-tasks';
  const stage=options.nativeStage??{width:1280,height:720};
  if(this.localAssets){
   const gate=new CreatedTaskGate(host.revisions,repository,authority,options.enableResearchProfile===true,renderSettlement);
   const verifier=new PreparedDraftVerifier(options.vendorRoot,{stageDomainRoot:taskRoot,personalUse:task=>personalLocalUse(host.revisions,task.request.project_id,task.request.execution.run_id),blobPath:asset=>this.localAssets!.blobPathForFact(asset)});
   const jobs=host.jobs instanceof PersistentJobStore?host.jobs:new PersistentJobStore(host.revisions);
   this.#tasks=new CreatedTaskApplication({researchEnabled:options.enableResearchProfile===true,settlement:renderSettlement,revisions:host.revisions,repository,workflow,authority,jobs,worker:{capacity:1,pollMs:options.worker?.pollMs??250},createProcessor:(store)=>{
    const draft=new CreatedDraftTaskProcessor(host,store,gate,repository,workflow,authority,this.localAssets!,verifier,{root:taskRoot,vendorRoot:options.vendorRoot,protectedRoots:[options.createdRoot,host.snapshots.projectRoot(''),options.vendorRoot],width:stage.width,height:stage.height,
     // The cover of a task is the FROZEN fact of that task and nothing else: the
     // runtime never reads the latest candidates and never asks the registry whether
     // the source is still there.
     cover:async task=>readTaskFrozenCover({binding:task.request.cover_binding,private_candidate_root:this.#coverRoots.read_root,
      private_candidate_roots:this.#coverRoots.read_roots,
      project_id:task.request.project_id,run_id:task.request.execution.run_id})});
    this.#render=new CreatedRenderProcessor({host,tasks:store,gate,repository,workflow,authority,snapshots:this.committedSnapshots,settlement:renderSettlement,
     hostGeneration:()=>this.#hostGeneration(),
     upstreamRoot:options.vendorRoot,packageRoot:personalDeliveryRoot(options.deliveryRoot,options.createdRoot+'-deliveries',
      [options.createdRoot,host.snapshots.projectRoot(''),options.vendorRoot,taskRoot,options.localAssets!.sourceRoot,options.localAssets!.storageRoot]),width:stage.width,height:stage.height});
    // The COVER CANDIDATE PRODUCTION is the cover branch of the same chain: the same
    // store, the same worker, the same Job authority and the same workflow service.
    // It is composed over the REAL authorities only — the real registry resolves the
    // registered bytes, the real committed snapshot authority proves the film's own
    // clips, and the real revision store holds the adoption and the Job rows.
    const cover=new CreatedCoverCandidateProcessor({tasks:store,gate,repository,workflow,revisions:host.revisions,jobs,
     creation:this.creation,native:this.committedSnapshots,resolver:this.localAssets!,
     // THE WRITE ROOT IS THE EXPLICITLY AUTHORISED ONE, never the read root and never
     // a derived fallback: a Host that was not given a writable purpose root has no
     // production at all.
     private_candidate_root:this.#coverRoots.write_root,may_produce:this.#coverRoots.may_produce});
    return createdMediaProcessor(draft,this.#render,cover);
   }});
   this.#source=new CreatedSourceApplication({researchEnabled:options.enableResearchProfile===true,host,creation:this.creation,tasks:this.#tasks.tasks,assets:this.localAssets,verifier,
    selection:this.nativeObservation.service,stageDomainRoot:taskRoot,privateRoot:options.createdRoot+'-publication',createdRoot:options.createdRoot,sessionGuard});
   this.#previews=new CreatedPreviewWorker({researchEnabled:options.enableResearchProfile===true,revisions:host.revisions,jobs,creation:this.creation,source:this.#source,
    tasks:this.#tasks.tasks,verifier,workflow,upstreamRoot:options.vendorRoot,workspaceRoot:options.createdRoot+'-preview-workspaces',
    objectRoot:options.reviewMediaObjectRoot??options.createdRoot+'-preview-objects',protectedRoots:[options.createdRoot,taskRoot,host.snapshots.projectRoot(''),options.vendorRoot,...this.localAssets.protectedRoots()],
    ...personalPreviewProfile(stage.width,stage.height),pollMs:options.worker?.pollMs??250});
   this.#capabilities=new PersonalCapabilities({researchEnabled:options.enableResearchProfile===true,upstreamRoot:options.vendorRoot,width:stage.width,height:stage.height,executorsReady:()=>!!this.#tasks&&!!this.#source&&this.#previews?.ready()===true&&this.#render?.ready()===true&&!this.#closing});
   runAuthority=this.#source.reviewAuthority;
  }else runAuthority=new CreatedRunAuthority({sessionGuard});
  this.#runAuthority=runAuthority;
  this.#deliveryHttp=new CreatedDeliveryHttp(this.auth,()=>host.origin,()=>this.#render);
  this.#reviewMedia=new ReviewMediaHttp({auth:this.auth,origin:()=>host.origin,
   assertOwner:(projectId,principalId)=>authority.assertOwner(projectId,principalId),
   ...(this.#previews?{bindings:new CreatedPreviewBindings({revisions:host.revisions,creation:this.creation,workflow,receipts:this.#previews.receipts})}:{}),
   reader:new PreparedReviewMediaReaderImpl(options.reviewMediaObjectRoot??options.createdRoot+'-preview-objects')});
  // One owner/project/Job lookup, shared by Context and job.read. An unknown
  // producer is unavailable, not a bootstrap revision conflict or hidden Job.
  const jobReceipts:ProjectJobReceiptPort={read:(projectId,jobId,principalId)=>{
   // Bootstrap receipts exist before the first committed origin. Receipt visibility
   // uses reserved project ownership; creative/context authority still requires commit.
   if(!this.creation.ownsProject(projectId,principalId))throw new AgentRouteError('NOT_FOUND');
   const job=host.revisions.readJob(jobId);
   if(!job||job.project_id!==projectId)throw new AgentRouteError('NOT_FOUND');
   const previewReceipt=this.#previews?.receipt(jobId,principalId);if(previewReceipt)return previewReceipt;
   const taskReceipt=this.#tasks?.tasks.taskReceipt(jobId,principalId)??null;
   if(taskReceipt){if(taskReceipt.project_id!==projectId)throw new AgentRouteError('NOT_FOUND');return taskReceipt;}
   if(this.creation.forProject(projectId)?.job_id!==jobId)return null;
   return this.creation.receiptForJob(jobId,principalId);
  }};
  const context=new ProjectContextService(host,this.creation,authority,workflow,this.nativeObservation.service,options.instance?()=>options.instance!().generation:undefined,jobReceipts);
  // The completion's own reasons are Host-internal diagnostics: they reach the Host's bounded
  // ring and neither the receipt nor the contract.
  const creative=creativeHandlers(new CreativeService({repository,researchEnabled:options.enableResearchProfile===true,artifactAuthority:authority.assertArtifact,contentAuthority:authority.assertContent,diagnostics:host.failures}));
  const caller=(principal:AgentPrincipal)=>{
   if(principal.channel==='native_bridge')throw new AgentRouteError('ORIGIN_REJECTED');
   return createTrustedCallerContext({principal_id:principal.principal_id,channel:principal.channel,source:principal.channel==='trusted_ui'?'trusted_ui':'driver_relay',session_ref:principal.session_ref});
  };
  if (routeTemplates) this.workflowRoute = async (operation, input, principal) => {
   const context = caller(principal);
   switch (operation) {
    case 'workflow.route.list': {
     validateWorkflowRouteInput(operation, input);
     return { routes:routeTemplates.list(context) };
    }
    case 'workflow.route.save': return routeTemplates.save(context, validateWorkflowRouteInput(operation, input));
    case 'workflow.route.read': {
     const {template_id, version} = validateWorkflowRouteInput(operation, input);
     return routeTemplates.read(context, template_id, version);
    }
    case 'workflow.route.publish': return routeTemplates.publish(context, validateWorkflowRouteInput(operation, input));
    case 'workflow.route.prepare': {
     const {request, binding} = validateWorkflowRouteInput(operation, input);
     authority.assertOwner(request.project_id, principal.principal_id);
     return workflow.prepareRun(request, context, binding);
    }
   }
  };
  this.dispatcher=new ApplicationDispatcher({...creative,
   ...(options.instance?{instance:async()=>{const identity=options.instance!();return {...identity,contract_version:options.enableResearchProfile?'cp-a0-r4+research-v1' as const:'cp-a0-r4+research-intake-v1' as const,
    capabilities:[...identity.capabilities.filter(c=>c.id!=='research_intake'),{id:'research_intake',version:1 as const,state:'available' as const,reason:options.enableResearchProfile?'research_content_storage':'content_storage_only_execution_profile_unavailable'},...(options.enableResearchProfile?[{id:'research_workflow',version:1 as const,state:this.productionReadiness().available?'available' as const:'blocked' as const,reason:this.productionReadiness().available?'fixed_research_profile_with_first_chapter_review':this.productionReadiness().reason}]:[]), ...(this.workflowRoute ? [{id:'workflow_route_reuse',version:1 as const,state:'available' as const,reason:'registered_personal_workflow_route_api'}]:[]), {id:'chapter-feedback-v1',version:1 as const,state:'available' as const,reason:'chapter_feedback_over_the_committed_snapshot'}]};}}:{}),
   ...(options.health?{'health.read':async()=>options.health!()}:{}),
   'context.read':(input,principal)=>context.read(input.project_id,caller(principal)),
   'workflow.run.read':(input,principal)=>{authority.assertOwner(input.project_id,principal.principal_id);return workflow.readRun(input,caller(principal));},
   'workflow.read':(input,principal)=>{authority.assertOwner(input.project_id,principal.principal_id);return workflow.readWorkflow(input.project_id,caller(principal));},
   // The reviewed workflow handlers. Every one of them keeps the owner check, and the
   // ones without a real producer stay unavailable instead of answering a fake success.
   'workflow.run.prepare':(input,principal)=>{authority.assertOwner(input.project_id,principal.principal_id);return workflow.prepareRun(input,caller(principal));},
   'workflow.run.authorize':(input,principal)=>{authority.assertOwner(input.project_id,principal.principal_id);return workflow.authorizeRun(input,caller(principal));},
   'workflow.run.start':(input,principal)=>{authority.assertOwner(input.project_id,principal.principal_id);return workflow.startRun(input,caller(principal));},
   'workflow.run.pause':(input,principal)=>{authority.assertOwner(input.project_id,principal.principal_id);return workflow.pauseRun(input,caller(principal));},
   'workflow.run.resume':(input,principal)=>{authority.assertOwner(input.project_id,principal.principal_id);return workflow.resumeRun(input,caller(principal));},
   'workflow.run.cancel':(input,principal)=>{authority.assertOwner(input.project_id,principal.principal_id);return workflow.cancelRun(input,caller(principal));},
   'review.read':(input,principal)=>{authority.assertOwner(input.project_id,principal.principal_id);return workflow.readReview(input,caller(principal));},
   'review.decide':(input,principal)=>{authority.assertOwner(input.project_id,principal.principal_id);return workflow.decideReview(input,caller(principal));},
   // NL-013 D-06 · the chapter feedback loop. The two reads answer from the committed
   // bytes of the current snapshot; the two writes are trusted-UI only, and every one
   // of the four keeps the owner check before it looks at any resource.
   'chapter.index.read':(input,principal)=>feedback.readChapterIndex(input,this.#feedbackPrincipal(principal)),
   'feedback.read':(input,principal)=>feedback.readFeedback(input,this.#feedbackPrincipal(principal)),
   // The two writes carry the session check of the caller: the trusted UI proves its
   // own session again at the write boundary, so a session that was revoked while the
   // facts were prepared writes neither a fact nor a receipt.
   'feedback.create':(input,principal)=>feedback.createFeedback(input,this.#feedbackPrincipal(principal),sessionCheckOf(principal)),
   'feedback.resolve':(input,principal)=>feedback.resolveFeedback(input,this.#feedbackPrincipal(principal),sessionCheckOf(principal)),
   'change.prepare':async(input,principal)=>{
    if(principal.channel==='native_bridge')throw new AgentRouteError('ORIGIN_REJECTED');
    if(!this.#source)throw new AgentRouteError('CAPABILITY_UNAVAILABLE');
    return this.#source.changes.prepare(input,principal.principal_id);
   },
   'change.apply':async(input,principal)=>{
    if(principal.channel==='native_bridge')throw new AgentRouteError('ORIGIN_REJECTED');
    if(!this.#source)throw new AgentRouteError('CAPABILITY_UNAVAILABLE');
    return this.#source.adoptions.apply(input,principal.principal_id);
   },
   'project.create':async(input,principal)=>{
    if(principal.channel==='native_bridge')throw new AgentRouteError('ORIGIN_REJECTED');
    if(!host.openFilmComposition)throw new AgentRouteError('CAPABILITY_UNAVAILABLE');
    return this.worker.create(input,principal.principal_id);
   },
   'delivery.read':async(input,principal)=>{
    if(principal.channel==='native_bridge')throw new AgentRouteError('ORIGIN_REJECTED');
    if(!this.#render)throw new AgentRouteError('CAPABILITY_UNAVAILABLE');
    return this.#render.read(input.project_id,input.job_id,principal.principal_id);
   },
   'job.read':async(input,principal)=>{
    if(principal.channel==='native_bridge')throw new AgentRouteError('ORIGIN_REJECTED');
    const receipt=jobReceipts.read(input.project_id,input.job_id,principal.principal_id);
    if(!receipt)throw new AgentRouteError('CAPABILITY_UNAVAILABLE');
    return receipt;
   },
   'task.prepare':async(input,principal)=>{
    if(principal.channel==='native_bridge')throw new AgentRouteError('ORIGIN_REJECTED');
    validateAgentRouteInput('task.prepare',input);
    // The frozen cover is an INTERNAL Host derivation, never a public request field.
    // A public request that carries one is refused HERE — before the reservation and
    // before any replay side effect — so no external caller can write an unproven
    // cover fact into the authoritative durable task input.
    if(input.cover_binding!==undefined)throw new AgentRouteError('INVALID_REQUEST');
    if(!this.#tasks)throw new AgentRouteError('CAPABILITY_UNAVAILABLE');
    if(input.kind==='render_snapshot'&&!this.#render)throw new AgentRouteError('CAPABILITY_UNAVAILABLE');
    if(!this.creation.ownsProject(input.project_id,principal.principal_id))throw new AgentRouteError('NOT_FOUND');
    const {use_host_render_defaults:defaults,...request}=input;
    const normalized=input.kind==='render_snapshot'&&input.render_spec===null&&defaults===true?{...request,render_spec:this.#render!.defaultSpec()}:request;
    // THE EXACT HISTORICAL REPLAY, BEFORE THE MUTABLE READS. The run's accepted cover
    // gate and the candidate media are read below, and both move with the run: a run
    // that accepted its cover in the meantime must never split this key into another
    // task, and a candidate set that can no longer be read must never take a receipt
    // that already answers this request away. The identity is the ORIGINAL one, so a
    // body that really conflicts is still refused.
    if(input.kind==='assemble_draft'&&input.execution.step_id===COVER_PRODUCER_STAGE_ID){
     const replay=this.#tasks.tasks.recallTask(normalized,principal.principal_id);
     if(replay!==null)return replay.task.accepted;
    }
    // THE COVER IS DERIVED FROM THE RUN AS IT IS NOW. The derivation is a mutable read:
    // the run's own accepted cover gate and the candidate set it names.
    const covered=await this.#frozenCoverBinding(normalized,principal.principal_id);
    // THE PRODUCTION SWITCH. A request that is the cover CANDIDATE PRODUCTION - a
    // cover stage task that carries no frozen cover - is refused when the production
    // is switched off, and the refusal happens BEFORE the reservation: no Job, no
    // idempotency key, no execution attempt, nothing at all is written. A request
    // that carries the accepted cover is the PACKAGING and is not this production:
    // the switch does not touch it.
    if(isCoverCandidateProduction(covered)&&!this.#coverRoots.may_produce)throw new AgentRouteError('CAPABILITY_UNAVAILABLE');
    const reserved=this.#tasks.tasks.reserve(covered,principal.principal_id,{job_kind:input.kind==='render_snapshot'?'render':'snapshot_publish',max_attempts:3});
    return reserved.task.accepted;
   },
   'job.cancel':async(input,principal)=>{
    if(principal.channel==='native_bridge')throw new AgentRouteError('ORIGIN_REJECTED');
    if(!this.#tasks)throw new AgentRouteError('CAPABILITY_UNAVAILABLE');
    if(!this.creation.ownsProject(input.project_id,principal.principal_id))throw new AgentRouteError('NOT_FOUND');
    const jobs=host.jobs instanceof PersistentJobStore?host.jobs:new PersistentJobStore(host.revisions);
    // The Job authority decides which project a Job belongs to. A Job of another project
    // is not this project's Job - not even when the same owner owns both - so the
    // refusal happens here, before anything is written and before any state changes.
    const job=jobs.get(input.job_id);
    if(!job||job.project_id!==input.project_id)throw new AgentRouteError('NOT_FOUND');
    const previewExecution=this.#previews?.execution(input.job_id,principal.principal_id);
    if(previewExecution){
     if(canonicalDigest(previewExecution)!==canonicalDigest(input.execution))throw new AgentRouteError('RUN_SCOPE_REQUIRED');
     jobs.requestCancel(input.job_id);
     return this.#previews!.receipt(input.job_id,principal.principal_id)!;
    }
    const task=this.#tasks.tasks.read(input.job_id,principal.principal_id);
    if(task.request.project_id!==input.project_id)throw new AgentRouteError('NOT_FOUND');
    // The cancellation must name the very execution binding of the reservation.
    const execution=input.execution,e=task.request.execution;
    if(execution.run_id!==e.run_id||execution.plan_version!==e.plan_version||execution.step_id!==e.step_id||execution.attempt!==e.attempt||execution.input_digest!==e.input_digest||execution.run_scope_digest!==e.run_scope_digest||execution.authorization_id!==e.authorization_id)throw new AgentRouteError('REVISION_CONFLICT');
    jobs.requestCancel(input.job_id);
    return this.#tasks.tasks.receipt(input.job_id,principal.principal_id);
   },
  });
 }

 /** The attachment service of the real delivery producer.
  *
  * It reads the delivery through the very reader `agent.v1/delivery.read` uses, so the
  * project, the owner and the ready state are decided there and not a second time.
  * The reader hands over the internal facts of that same read — the package, the
  * object, the manifest and the file table it verified, and the identity of the Job
  * receipt it read — so that an attachment is located from the authority that
  * authorised it and not from a second reading of the published index.
  * Without the producer there is no published delivery, and the surface stays
  * unavailable instead of answering about a package nobody published. */
 #attachmentService():DeliveryAttachmentService|null{
  const render=this.#render;if(!render)return null;
  if(this.#attachments===null)this.#attachments=new DeliveryAttachmentService({packages:render.packages,readAuthorisation:(project_id,job_id,principal_id)=>render.readAuthorised(project_id,job_id,principal_id)});
  return this.#attachments;
 }

 /** The one native-open service. The Host route and the workbench delegate both go
  * through it, so a reopened native view is the very same entry the Host issues. */
 async #openNative(projectId:string,principal:AgentPrincipal):Promise<unknown>{
  if(principal.channel!=='trusted_ui'||!this.auth.isPrincipalActive(principal))throw new ProductError('UNAUTHORIZED','A current trusted workbench is required');
  const caller=createTrustedCallerContext({principal_id:principal.principal_id,channel:'trusted_ui',source:'trusted_ui',session_ref:principal.session_ref});
  const prepared=await this.nativeWorkspaces.prepare(projectId,caller);
  const descriptor=await this.#host.m5Supervisor.ensure(projectId,'created-native-open');
  if(!this.auth.isPrincipalActive(principal))throw new ProductError('UNAUTHORIZED','The workbench session ended');
  if(!this.nativeWorkspaces.isPrepared(prepared))throw new ProductError('REVISION_CONFLICT','The prepared native version changed');
  const path=new URL(descriptor.url).pathname.match(/^\/projects\/([A-Za-z0-9_-]{1,200})$/);if(!path)throw new ProductError('CAPABILITY_UNAVAILABLE','The native project identity is unavailable');
  const generation=this.#hostGeneration();
  const commit=this.#host.revisions.activeCommit(projectId);
  if(!commit||commit.revision!==prepared.revision||commit.snapshot_id!==prepared.snapshot_id||commit.source_digest!==prepared.source_digest)throw new ProductError('REVISION_CONFLICT','The native opening base changed');
  let refs=this.#nativeRefs.get(prepared);if(!refs){refs=new Map();this.#nativeRefs.set(prepared,refs);}
  let workspace_ref=refs.get(path[1]!);
  if(!workspace_ref){
   workspace_ref='ws_'+randomUUID().replaceAll('-','');
   this.nativeWorkspaces.registerWorkspaceRef(prepared,workspace_ref,{project_id:projectId,principal_id:principal.principal_id,
    transaction_id:commit.transaction_id,revision:prepared.revision,snapshot_id:prepared.snapshot_id,source_digest:prepared.source_digest,native_project_id:path[1]!});
   refs.set(path[1]!,workspace_ref);
  }
  const isCurrent=()=>(this.#hostGeneration())===generation&&this.auth.isPrincipalActive(principal)&&this.nativeWorkspaces.isLivePrepared(prepared);
  const entry=this.#host.issueNativeEntry({project_id:projectId,native_project_id:path[1]!,owner_session_ref:principal.session_ref,instance_generation:generation,revision:prepared.revision,snapshot_id:prepared.snapshot_id,source_digest:prepared.source_digest,isCurrent,readWorkbench:()=>this.createdWorkbench.read(projectId,caller),readCaptions:binding=>this.nativeObservation.readCaptions(binding),ui:this.#uiDelegate(projectId,principal,generation),
   nativeObservation:{port:this.nativeObservation.service,project_id:projectId,native_project_id:path[1]!,owner_session_ref:principal.session_ref,instance_generation:generation,
    revision:prepared.revision,snapshot_id:prepared.snapshot_id,source_digest:prepared.source_digest,isCurrent,
    workspace:{workspace_ref,revision:prepared.revision,snapshot_id:prepared.snapshot_id,source_digest:prepared.source_digest}}});
  return validateNativeEntry({format:'narralens.native-entry@1.0',project_id:projectId,revision:prepared.revision,snapshot_id:prepared.snapshot_id,native_state:'unconfirmed',...entry});
 }

 /** The independent workbench UI delegate (CR-R1-001 §2).
  *
  * It is created here, in the authenticated trusted UI branch, and never from a request
  * body. It captures the real principal, the real project and the real owner session,
  * and it calls this application's own dispatcher and services - never an HTTP loopback
  * and never a second authority. */
 #uiDelegate(projectId:string,principal:AgentPrincipal,generation:number):NativeStudioUiGrantV1 {
  const parentExpiry=principal.expires_at;
  const expiry=Math.min(parentExpiry,Date.now()+UI_MAX_LIFETIME_MS);
  const isCurrent=()=>this.auth.isPrincipalActive(principal)&&(this.#hostGeneration())===generation;
  const caller=createTrustedCallerContext({principal_id:principal.principal_id,channel:'trusted_ui',source:'trusted_ui',session_ref:principal.session_ref});
  return {
   project_id:projectId,
   owner_session_ref:principal.session_ref,
   instance_generation:generation,
   expires_at:expiry,
   isCurrent,
   invoke:(input:NativeStudioUiInvokeInput)=>this.#uiInvoke(input,projectId,principal,caller),
   openReviewMedia:async(input:{readonly ref:string;readonly range?:{readonly offset:number;readonly length:number};readonly signal?:AbortSignal})=>{
    // The supplied signal is forwarded into the real reader, and the owner and the
    // current package binding are checked before and after the open.
    if(input.signal?.aborted)throw new AgentRouteError('INVALID_REQUEST');
    if(input.ref.startsWith('dl_')){if(!this.#render)throw new AgentRouteError('CAPABILITY_UNAVAILABLE');return this.#render.openMediaForReference(projectId,input.ref,principal.principal_id);}
    // An attachment of a published delivery. Its reference is an identifier and not a
    // credential: the open proves the project, the owner, the ready Job, the manifest
    // and the immutable package again before a byte is served.
    if(input.ref.startsWith(ATTACHMENT_REF_PREFIX)){const attachments=this.#attachmentService();if(!attachments)throw new AgentRouteError('CAPABILITY_UNAVAILABLE');const media=await attachments.open(projectId,input.ref,principal.principal_id);if(!media)throw new AgentRouteError('NOT_FOUND');return media;}
    // A cover candidate of the run's current cover package. Its reference is an
    // identifier in its own namespace, not a credential: the open proves the project,
    // the owner, the current run, the current cover package, the candidate set's own
    // immutable version and the named bytes again before a byte is served.
    if(input.ref.startsWith(COVER_CANDIDATE_REF_PREFIX)){return this.#openCoverCandidateMedia(input.ref,projectId,principal,caller);}
    const media=await this.#reviewMedia.openMedia(projectId,input.ref,{principal_id:principal.principal_id,channel:principal.channel,session_ref:principal.session_ref},{...(input.range===undefined?{}:{range:input.range}),...(input.signal===undefined?{}:{signal:input.signal})});
    return media;
   },
  };
 }

 /** One closed UI call. The envelope carries the original DTO untouched, and the
  * original validators see exactly what the caller sent. */
 async #uiInvoke(input:NativeStudioUiInvokeInput,projectId:string,principal:AgentPrincipal,caller:ReturnType<typeof createTrustedCallerContext>):Promise<NativeStudioUiInvokeResult>{
  try{
   // The closed set is enforced on both sides of the boundary: the gateway consults the
   // same registry, and the delegate refuses an operation the registry does not name.
   const allowed=workbenchUiRegistry.operation_allowlist[input.surface];
   if(!allowed||!allowed.includes(input.operation))throw new AgentRouteError('CAPABILITY_UNAVAILABLE');
   if(input.surface==='agent.v1'){
    const route=agentRoutes.find(row=>row.id===input.operation);
    if(!route)throw new AgentRouteError('CAPABILITY_UNAVAILABLE');
    if(route.input===null&&input.input!==null&&(typeof input.input!=='object'||Array.isArray(input.input)||Object.keys(input.input).length!==0))throw new AgentRouteError('INVALID_REQUEST');
    const validated=route.input===null?undefined:validateAgentRouteInput(route.id as AgentRouteId,input.input);
    // The gateway's own current-session check travels with the principal into the
    // Host: a trusted UI write proves its session again at its write boundary, so a
    // UI session that was revoked while the facts were prepared writes nothing.
    const who:SessionAwarePrincipal=input.assertSessionCurrent===undefined?principal:{...principal,assert_session_current:input.assertSessionCurrent};
    const result=await (this.dispatcher.invoke as unknown as (id:string,value:unknown,who:AgentPrincipal)=>Promise<unknown>)(route.id,validated,who);
    return {status:200,body:validateAgentRouteOutput(route.id as AgentRouteId,result)};
   }
   if(input.surface==='local-assets.v1'){
    if(!this.#inventory)throw new AgentRouteError('CAPABILITY_UNAVAILABLE');
    if(input.operation==='local-source-files.read')return {status:200,body:await this.#inventory.listSourceFiles(projectId,caller,this.#query(input.input,projectId))};
    if(input.operation==='local-assets.import')return {status:200,body:await this.#inventory.importAsset(projectId,input.input,caller)};
    if(input.operation==='local-assets.read.ui'||input.operation==='asset-inventory.read')return {status:200,body:await this.#inventory.readInventory(projectId,caller,this.#query(input.input,projectId))};
    throw new AgentRouteError('CAPABILITY_UNAVAILABLE');
   }
   if(input.surface==='workbench.v1'){
    if(isWorkflowRouteOperation(input.operation)){
     if(!this.workflowRoute || input.operation==='workflow.route.prepare')throw new AgentRouteError('CAPABILITY_UNAVAILABLE');
     const value = await this.workflowRoute(input.operation, input.input, principal);
     return { status:200, body:validateWorkflowRouteOutput(input.operation, value) };
    }
    if(input.operation==='native.reopen'){
     // The input is exactly empty: the project comes from the delegate.
     if(input.input===null||typeof input.input!=='object'||Array.isArray(input.input)||Object.keys(input.input).length!==0)throw new AgentRouteError('INVALID_REQUEST');
     return {status:200,body:await this.#openNative(projectId,principal)};
    }
    if(input.operation==='review.part.describe'){
     const value=input.input;
     if(!value||typeof value!=='object'||Array.isArray(value))throw new AgentRouteError('INVALID_REQUEST');
     const record=value as Record<string,unknown>;
     const keys=Object.keys(record).sort().join(',');
     if(keys!=='artifact_ref,package_id,package_version,part_kind,run_id')throw new AgentRouteError('INVALID_REQUEST');
     const ref=record['artifact_ref'];
     if(!ref||typeof ref!=='object'||Array.isArray(ref))throw new AgentRouteError('INVALID_REQUEST');
     const refRecord=ref as Record<string,unknown>;
     if(typeof record['run_id']!=='string'||typeof record['package_id']!=='string'||!Number.isSafeInteger(record['package_version'])||typeof record['part_kind']!=='string'||typeof refRecord['id']!=='string'||!Number.isSafeInteger(refRecord['version'])||typeof refRecord['sha256']!=='string')throw new AgentRouteError('INVALID_REQUEST');
     return {status:200,body:await this.#reviewMedia.describe({run_id:record['run_id'],package_id:record['package_id'],package_version:record['package_version'] as number,part_kind:record['part_kind'],artifact_ref:{id:refRecord['id'],version:refRecord['version'] as number,sha256:refRecord['sha256']}},projectId,caller)};
    }
    if(input.operation==='narration.candidate.prepare'){
     // The caller names the work unit and the narration text and nothing else: the
     // project, the principal and the owner session come from this delegate, and the
     // provider address, the voice, the purpose and the model revision come from the
     // Host's own start-up configuration.
     const value=input.input;
     if(!value||typeof value!=='object'||Array.isArray(value))throw new AgentRouteError('INVALID_REQUEST');
     const record=value as Record<string,unknown>;
     if(Object.keys(record).sort().join(',')!=='text,work_unit_id')throw new AgentRouteError('INVALID_REQUEST');
     if(typeof record['work_unit_id']!=='string'||typeof record['text']!=='string')throw new AgentRouteError('INVALID_REQUEST');
     return {status:200,body:await this.#narrationCandidate(record['work_unit_id'],record['text'],projectId,principal,input.assertSessionCurrent)};
    }
    if(input.operation==='narration.candidate.read'){
     // The caller names the work unit and nothing else. This operation only reads the
     // Host's own durable record: it never contacts the voice service, never writes and
     // never repairs anything.
     const value=input.input;
     if(!value||typeof value!=='object'||Array.isArray(value))throw new AgentRouteError('INVALID_REQUEST');
     const record=value as Record<string,unknown>;
     if(Object.keys(record).sort().join(',')!=='work_unit_id')throw new AgentRouteError('INVALID_REQUEST');
     if(typeof record['work_unit_id']!=='string')throw new AgentRouteError('INVALID_REQUEST');
     return {status:200,body:this.#narrationCandidateStatus(record['work_unit_id'],projectId,principal)};
    }
    if(input.operation==='delivery.handoff.read'){
     // The caller names the Job and nothing else: no path, no manifest, no digest. The
     // project, the principal and the owner session come from this delegate.
     const value=input.input;
     if(!value||typeof value!=='object'||Array.isArray(value))throw new AgentRouteError('INVALID_REQUEST');
     const record=value as Record<string,unknown>;
     const jobId=record['job_id'];
     if(Object.keys(record).length!==1||typeof jobId!=='string'||!/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(jobId))throw new AgentRouteError('INVALID_REQUEST');
     if(!this.#render)throw new AgentRouteError('CAPABILITY_UNAVAILABLE');
     // The same real reader `agent.v1/delivery.read` uses, so ownership is decided there.
     // The published-attachment service is the judge of the attachments, in this same
     // session: the note lists a supplement as obtainable only when that service says it
     // can be obtained, against this same immutable ready manifest.
     // The title is the one this delivery's own run proves, and it is asked about this
     // Job alone: a Job whose run proves nothing keeps the title derived from the
     // delivery, so an old package never borrows the intake's current title. The receipt
     // the settlement wrote is read first: a delivery that froze its title keeps it, and
     // the chain is not walked again over heads that may have moved since.
     const titles={
      resolve:(input:{project_id:string;job_id:string;principal_id:string;receipt?:unknown|null})=>resolveDeliveryTitleBinding(this.#workflowRepository,input.project_id,input.job_id,input.receipt??null),
     };
     // The delivery is read once, through the production reader, and the receipt that
     // read verified is handed over with it: the title is read from that very receipt
     // and not from a second query of the Job ledger, which could by then name another
     // receipt than the one the delivery was authorised with.
     const reader={
      read:(project_id:string,job_id:string,principal_id:string)=>this.#render!.readWithReceipt(project_id,job_id,principal_id),
     };
     return {status:200,body:await readCreatorHandoffNote(reader,projectId,jobId,principal.principal_id,this.#attachmentService()??undefined,titles)};
    }
    if(input.operation==='delivery.attachment.describe'){
     // The caller names the Job and the attachment id and nothing else: no file name,
     // no path, no address, no type. The project, the principal and the owner session
     // come from this delegate, and the name and the type of the file come from the
     // verified package.
     const value=input.input;
     if(!value||typeof value!=='object'||Array.isArray(value))throw new AgentRouteError('INVALID_REQUEST');
     const record=value as Record<string,unknown>;
     if(Object.keys(record).sort().join(',')!=='attachment_id,job_id')throw new AgentRouteError('INVALID_REQUEST');
     const jobId=record['job_id'],attachmentId=record['attachment_id'];
     if(typeof jobId!=='string'||typeof attachmentId!=='string')throw new AgentRouteError('INVALID_REQUEST');
     const attachments=this.#attachmentService();if(!attachments)throw new AgentRouteError('CAPABILITY_UNAVAILABLE');
     return {status:200,body:await attachments.describe({project_id:projectId,job_id:jobId,attachment_id:attachmentId},principal.principal_id)};
    }
    if(input.operation==='cover.candidate.read'){
     // The caller names the run and the cover package and its version, and nothing
     // else: the project, the principal and the owner session come from this delegate.
     // The candidate set is the one the PACKAGE named; the caller never names it, so a
     // caller cannot choose a set, and it never names a path or a digest.
     const value=input.input;
     if(!value||typeof value!=='object'||Array.isArray(value))throw new AgentRouteError('INVALID_REQUEST');
     const record=value as Record<string,unknown>;
     if(Object.keys(record).sort().join(',')!=='package_id,package_version,run_id')throw new AgentRouteError('INVALID_REQUEST');
     if(typeof record['run_id']!=='string'||typeof record['package_id']!=='string'||!Number.isSafeInteger(record['package_version'])||(record['package_version'] as number)<1)throw new AgentRouteError('INVALID_REQUEST');
     return {status:200,body:await this.#coverCandidateDescriptor({run_id:record['run_id'],package_id:record['package_id'],package_version:record['package_version'] as number},projectId,principal,caller)};
    }
    if(input.operation==='cover.packaging.request'){
     // The caller names the RUN and nothing else: the project, the principal and the
     // owner session come from this delegate. No path, no candidate id, no digest, no
     // binding and no idempotency key may be named by the caller: every fact of the
     // request is read by the Host itself.
     const value=input.input;
     if(!value||typeof value!=='object'||Array.isArray(value))throw new AgentRouteError('INVALID_REQUEST');
     const record=value as Record<string,unknown>;
     if(Object.keys(record).sort().join(',')!=='run_id')throw new AgentRouteError('INVALID_REQUEST');
     if(typeof record['run_id']!=='string'||record['run_id'].length===0)throw new AgentRouteError('INVALID_REQUEST');
     return {status:200,body:await this.#requestCoverPackage(record['run_id'],projectId,principal,caller)};
    }
    if(input.operation==='cover.supplement.publish'){
     // This is a separate, explicit action after the cover decision. The caller names
     // only the current run; the Host re-derives the accepted binding and every source
     // fact. In particular, accepting a preview never reaches this publication path.
     const value=input.input;
     if(!value||typeof value!=='object'||Array.isArray(value))throw new AgentRouteError('INVALID_REQUEST');
     const record=value as Record<string,unknown>;
     if(Object.keys(record).sort().join(',')!=='run_id'||typeof record['run_id']!=='string'||record['run_id'].length===0)throw new AgentRouteError('INVALID_REQUEST');
     return {status:200,body:await this.#publishCoverSupplement(record['run_id'],projectId,principal,caller,input.assertSessionCurrent)};
    }
    throw new AgentRouteError('CAPABILITY_UNAVAILABLE');
   }
   throw new AgentRouteError('CAPABILITY_UNAVAILABLE');
  }catch(error){
   // A session that went stale during the call is the Gateway's own answer, not a Host
   // refusal: the delegate re-checks it after this returns and answers with its own code.
   if(error instanceof StudioAccessError)throw error;
   const code=agentErrorCode(error);
   const status=STATUS.get(code)??500;
   const narration=error instanceof NarrationCandidateRouteError?error:null;
   const message=narration===null?'该操作当前不可用或被拒绝。':narrationCandidateMessage(narration.narrationReason,narration.narrationSuccessor);
   return {status,body:validateAgentDefinition('Error',{schema_version:'agent.v1',correlation_id:randomUUID(),code,http_status:status,message,retryable:code==='HOST_RESOURCE_EXHAUSTED',next_actions:['open_trusted_workbench']})};
  }
 }

 /** The cover candidates of the cover package the run's own cover gate points at.
  *
  * The delegate is the only source of the project, the principal and the owner session;
  * the request body carries the run and the package and nothing else. The facts are
  * read again through the project's own authority - the exact candidate artifact
  * version, its kind, its recomputed body digest, the digest the package names and the
  * disk inventory - so a description file alone proves nothing.
  *
  * The disk read is an await, so the ownership and the whole binding - the current run,
  * the cover gate, the package and the candidate set's own immutable version - are
  * proved AGAIN with the same session before the listing is returned. A gate that was
  * withdrawn or a package that was swapped while the bytes were read is refused here,
  * not served as a stale listing.
  *
  * It writes nothing: a run without a cover package answers NOT_FOUND, never an empty
  * list and never 503. */
 async #coverCandidateDescriptor(input:{readonly run_id:string;readonly package_id:string;readonly package_version:number},projectId:string,principal:AgentPrincipal,caller:TrustedCallerContext):Promise<CoverCandidateDescriptorV1>{
  if(principal.channel!=='trusted_ui')throw new AgentRouteError('ORIGIN_REJECTED');
  const current=await this.#currentCoverRun(projectId,caller);
  if(current.run_id!==input.run_id)throw new AgentRouteError('NOT_FOUND');
  if(current.gated){
   const facts=await readCoverCandidateFacts({
    authority:this.#authority,repository:this.#workflowRepository,caller,project_id:projectId,
    private_candidate_root:this.#coverRoots.read_root,private_candidate_roots:this.#coverRoots.read_roots,current_run:this.#coverCurrentRun,
    assert_owner:()=>this.#authority.assertOwner(projectId,principal.principal_id),
    expected:{run_id:input.run_id,package_id:input.package_id,package_version:input.package_version}});
   return coverCandidateDescriptor(facts,principal.session_ref);
  }
  // THE PERSONAL CHAIN: the run's own cover package, and the personal profile has no
  // cover gate to point at it.
  const ports=this.#coverPackaging;if(!ports)throw new AgentRouteError('CAPABILITY_UNAVAILABLE');
  const facts=await readPersonalCoverCandidateFacts({ports,caller,project_id:projectId,run_id:input.run_id,
   expected:{package_id:input.package_id,package_version:input.package_version}});
  return coverCandidateDescriptor(facts,principal.session_ref);
 }

 /** THE CURRENT RUN AND THE ANCHOR OF ITS COVER PACKAGE.
  *
  * The legacy chain anchors the cover package on the run's own COVER GATE; the personal
  * chain anchors it on the run's own checkpoint entry of that package, because the
  * personal profile has no cover gate and must not grow one. The anchor is read from
  * the run's OWN records, never from the caller, and it is the same rule the workflow
  * service already applies to the current run. */
 async #currentCoverRun(projectId:string,caller:TrustedCallerContext):Promise<{readonly run_id:string;readonly gated:boolean}>{
  const current=await this.#workflowRepository.transaction(tx=>this.#coverCurrentRun(tx,projectId,caller));
  if(current===null)throw new AgentRouteError('NOT_FOUND');
  return {run_id:current.run_id,gated:current.gates.some(gate=>gate.kind==='cover')};
 }

 /** THE PERSONAL COVER PACKAGE OF ONE RUN.
  *
  * The narrow, dedicated request: it names the run and nothing else. The project, the
  * principal and the owner session come from this delegate, and every fact of the
  * request — the run, the trusted sample, the accepted adoption, the committed source,
  * the owner and the candidate bytes — is read by the Host itself. */
 async #requestCoverPackage(runId:string,projectId:string,principal:AgentPrincipal,caller:TrustedCallerContext):Promise<unknown>{
  if(principal.channel!=='trusted_ui')throw new AgentRouteError('ORIGIN_REJECTED');
  const ports=this.#coverPackaging;if(!ports)throw new AgentRouteError('CAPABILITY_UNAVAILABLE');
  return requestPersonalCoverPackage({ports,workflow:this.#workflowService,caller,project_id:projectId,run_id:runId});
 }

 /** Publish the accepted personal cover as a new immutable snapshot supplement.
  *
  * The call is separate from review.decide and is admitted only from the trusted
  * workbench. It creates no Job, RunGate, chapter attempt or delivery transition.
  */
 async #publishCoverSupplement(runId:string,projectId:string,principal:AgentPrincipal,caller:TrustedCallerContext,
   assertSessionCurrent?:()=>void):Promise<Readonly<Record<string,unknown>>>{
  if(principal.channel!=='trusted_ui')throw new AgentRouteError('ORIGIN_REJECTED');
  const ports=this.#coverPackaging;if(!ports||!this.#host.openFilmComposition)throw new AgentRouteError('CAPABILITY_UNAVAILABLE');
  const assertSession=()=>{
   if(assertSessionCurrent)assertSessionCurrent();
   else if(!this.auth.isPrincipalActive({principal_id:principal.principal_id,channel:'trusted_ui',session_ref:principal.session_ref,expires_at:0}))throw new ProductError('UNAUTHORIZED','The trusted workbench session has ended');
  };
  this.#authority.assertOwner(projectId,principal.principal_id);assertSession();
  const current=await this.#currentCoverRun(projectId,caller);
  if(current.run_id!==runId||current.gated)throw new AgentRouteError('NOT_FOUND');
  const idempotencyKey=`cover-supplement-${canonicalDigest({project_id:projectId,run_id:runId,operation:'personal_cover_supplement'}).slice(0,32)}`;
  const prior=this.#host.revisions.coverSupplementIdempotency(projectId,idempotencyKey);
  if(prior){
   let request:Record<string,unknown>;
   try{request=JSON.parse(prior.transaction.request_json) as Record<string,unknown>;}catch{throw new Error('COVER_SUPPLEMENT_REPLAY_MALFORMED');}
   if(prior.transaction.state!=='committed'||request.format!=='narralens.cover-supplement-request@1'||request.project_id!==projectId||request.run_id!==runId
     ||prior.response.format!=='narralens.cover-supplement-receipt@1'||prior.response.snapshot_id!==prior.transaction.snapshot_id
     ||prior.response.source_digest!==prior.transaction.source_digest_after)throw new Error('COVER_SUPPLEMENT_REPLAY_MISMATCH');
   assertSession();return prior.response;
  }
  return this.#host.coordinator.publishCoverSupplement(projectId,randomUUID(),async()=>{
   this.#authority.assertOwner(projectId,principal.principal_id);assertSession();
   const stillCurrent=await this.#currentCoverRun(projectId,caller);
   if(stillCurrent.run_id!==runId||stillCurrent.gated)throw new AgentRouteError('NOT_FOUND');
   const active=this.#host.revisions.activeCommit(projectId);
   if(!active||active.engine!=='openfilm')throw new AgentRouteError('CAPABILITY_UNAVAILABLE');
   const baseFact=this.creation.sourceFact(projectId,active.snapshot_id);
   if(!baseFact)throw new AgentRouteError('REVISION_CONFLICT');
   const binding=await freezePersonalCoverBinding({ports,project_id:projectId,run_id:runId,principal_id:principal.principal_id});
   if(binding===null)throw new AgentRouteError('APPROVAL_REQUIRED');
   assertSession();
   const stagingRoot=resolve(`${this.#options.createdRoot}-cover-stage-${randomUUID()}`);
   const baseRoot=resolve(this.#host.snapshots.snapshotRoot(projectId,active.snapshot_id),'source');
   const closure=await buildCoverSupplementClosure({project_id:projectId,run_id:runId,base_root:baseRoot,base_fact:baseFact,
    binding,private_candidate_root:this.#coverRoots.read_root,private_candidate_roots:this.#coverRoots.read_roots,
    target_root:stagingRoot,protected_roots:[this.#options.createdRoot,this.#host.snapshots.projectRoot(''),this.#options.vendorRoot,
     ...(this.#host.nativeStudioRuntimeRoot?[this.#host.nativeStudioRuntimeRoot]:[])]});
   let published:{snapshot_id:string;source_digest:string;created:boolean}|undefined;
   let transactionId:string|undefined;
   try{
    const targetSnapshot=snapshotIdFor(projectId,closure.source_digest);
    const producerLineageDigest=canonicalDigest({format:'narralens.cover-supplement-lineage@1',project_id:projectId,run_id:runId,
     base_snapshot_id:active.snapshot_id,base_revision:active.revision,base_source_digest:active.source_digest,
     cover_binding:binding.digest,cover_id:closure.cover.cover_id,candidate_set_id:closure.cover.candidate_set_id,
     selection_digest:closure.cover.selection_digest,target_snapshot_id:targetSnapshot,target_source_digest:closure.source_digest,
     source_fact:closure.fact});
    const request={format:'narralens.cover-supplement-request@1',project_id:projectId,run_id:runId,
     base_revision:active.revision,base_snapshot_id:active.snapshot_id,base_source_digest:active.source_digest,
     target_snapshot_id:targetSnapshot,target_source_digest:closure.source_digest,idempotency_key:idempotencyKey,
     cover_binding:binding,producer_lineage_digest:producerLineageDigest,source_fact:closure.fact};
    const requestJson=canonicalJson(request),requestDigest=canonicalDigest(request);
    transactionId=this.#host.coordinator.beginTransaction({projectId,kind:'snapshot_publish',requestJson,requestHash:requestDigest,
     baseRevision:active.revision,correlationId:randomUUID()});
    this.#host.coordinator.preconditionsChecked(transactionId,active.source_digest);
    this.#host.coordinator.stage(transactionId);
    this.#host.coordinator.validate(transactionId);
    published=await this.#host.snapshots.publish({projectId,engine:'openfilm',engineUpstreamSha:OPENFILM_UPSTREAM_SHA,
     sourceRoot:closure.root,roots:closure.fact.roots,digest:{manifest:closure.manifest,source_digest:closure.source_digest,external_reference_count:0}});
    if(published.snapshot_id!==targetSnapshot||published.source_digest!==closure.source_digest)throw new Error('COVER_SUPPLEMENT_PUBLISHED_IDENTITY_MISMATCH');
    this.#host.coordinator.prepare(transactionId);
    assertSession();
    const receipt=this.#host.revisions.commitCoverSupplement({transaction_id:transactionId,project_id:projectId,run_id:runId,
     previous_revision:active.revision,expected_source_digest:active.source_digest,
     expected_control_revision:this.#host.revisions.controlRevision(projectId,active.revision),snapshot_id:published.snapshot_id,
     source_digest_after:published.source_digest,source_fact:closure.fact,idempotency_key:idempotencyKey,request_digest:requestDigest});
    assertSession();return receipt;
   }catch(error){
    if(transactionId){
     const tx=this.#host.revisions.projectTransaction(transactionId);
     if(tx&&tx.state!=='committed')this.#host.coordinator.abort(transactionId,'COVER_SUPPLEMENT_PUBLISH_FAILED');
    }
    if(published?.created){
     const activeNow=this.#host.revisions.activeCommit(projectId);
     if(activeNow?.snapshot_id!==published.snapshot_id)await this.#host.snapshots.rollback(projectId,published.snapshot_id);
    }
    throw error;
   }finally{await rm(stagingRoot,{recursive:true,force:true}).catch(()=>undefined);}
  });
 }

 /** The bytes of ONE named cover candidate.
  *
  * The reference is recomputed for every candidate of the current cover package and
  * compared: a reference issued for another package, another session, another set or
  * other bytes matches nothing and is refused. The bytes are read from the stable
  * private read root through the anchored, bounded read, and re-hashed before a byte
  * is served.
  *
  * The binding is proved AGAIN after the bytes were read, with the same session: a gate
  * that was withdrawn or a package that was swapped while the bytes were read is not
  * this one, and the media that was already opened is closed instead of being served. */
 async #openCoverCandidateMedia(reference:string,projectId:string,principal:AgentPrincipal,caller:TrustedCallerContext):Promise<CoverCandidateMediaHandle>{
  if(principal.channel!=='trusted_ui')throw new AgentRouteError('ORIGIN_REJECTED');
  const current=await this.#currentCoverRun(projectId,caller);
  if(current.gated)return openCoverCandidateMediaForSession({
   authority:this.#authority,repository:this.#workflowRepository,caller,project_id:projectId,
   private_candidate_root:this.#coverRoots.read_root,private_candidate_roots:this.#coverRoots.read_roots,current_run:this.#coverCurrentRun,
   session_ref:principal.session_ref,reference,
   assert_owner:()=>this.#authority.assertOwner(projectId,principal.principal_id)});
  // THE PERSONAL CHAIN: the reference is resolved against the CURRENT run's own cover
  // package, and the candidate bytes are re-hashed and re-bound before they are served.
  const ports=this.#coverPackaging;if(!ports)throw new AgentRouteError('CAPABILITY_UNAVAILABLE');
  return openPersonalCoverCandidateMedia({ports,caller,project_id:projectId,run_id:current.run_id,session_ref:principal.session_ref,reference});
 }

 /** One narration candidate for the delegate's own project.
  *
  * The order is the contract's: ownership and a valid committed project first, then the
  * Host's own configuration, and only then any file or provider read. A refusal carries
  * a closed wire code and the Host's own message; no upstream text and no private path
  * ever leaves. */
 async #narrationCandidate(workUnitId:string,text:string,projectId:string,principal:AgentPrincipal,sessionCheck?:()=>void):Promise<unknown>{
  if(principal.channel!=='trusted_ui')throw new AgentRouteError('ORIGIN_REJECTED');
  this.#authority.assertOwner(projectId,principal.principal_id);
  if(!this.#narration)throw new NarrationCandidateRouteError('CAPABILITY_UNAVAILABLE','operation_not_configured',null);
  // BOTH authorities are re-checked at the two irreversible points — immediately before
  // the durable claim that gates the upstream submission, and immediately before the
  // final link that publishes the candidate. The project authority is the Host's own;
  // the session currency is the Gateway's own in-process check, handed to this call by
  // the delegate and never a request field. A task that was already sent keeps its trail.
  const authorize=():void=>{
   if(principal.channel!=='trusted_ui')throw new AgentRouteError('ORIGIN_REJECTED');
   this.#authority.assertOwner(projectId,principal.principal_id);
   sessionCheck?.();
  };
  try{
   return await prepareNarrationCandidate({
    revisions:this.#host.revisions,projectId,workUnitId,text,
    config:this.#narration.config,attemptRoot:this.#narration.attemptRoot,sourceRoot:this.#narration.sourceRoot,
    authorize,
    ...(this.#narration.waitBudgetMs===undefined?{}:{waitBudgetMs:this.#narration.waitBudgetMs}),
    ...(this.#narration.pollIntervalMs===undefined?{}:{pollIntervalMs:this.#narration.pollIntervalMs}),
   });
  }catch(error){
   // An authorization failure raised by the re-check is not a narration refusal: it is
   // rethrown untouched, with its own wire code.
   if(error instanceof AgentRouteError||error instanceof ProductError||error instanceof StudioAccessError)throw error;
   const refused=error instanceof NarrationCandidateRefused?error:null;
   const reason=refused===null?narrationCandidateReason(error):refused.reason;
   throw new NarrationCandidateRouteError(narrationCandidateRefusal(error),reason,refused===null?null:refused.successor_work_unit_id);
  }
 }

 /** The read-only reconciliation of one work unit: the durable record and nothing else.
  * No provider request, no write, no repair — and no narration content, no binding and no
  * upstream identifier in the answer. */
 #narrationCandidateStatus(workUnitId:string,projectId:string,principal:AgentPrincipal):unknown{
  if(principal.channel!=='trusted_ui')throw new AgentRouteError('ORIGIN_REJECTED');
  this.#authority.assertOwner(projectId,principal.principal_id);
  try{
   // A record that already exists must stay readable when the provider is switched off:
   // the reconciliation reads the Host's own ledger and needs no configuration.
   return readNarrationCandidateStatus({revisions:this.#host.revisions,projectId,workUnitId,
    ...(this.#narration?{config:this.#narration.config}:{})});
  }catch(error){
   // This operation never submits, so a failure to answer is never an unknown outcome:
   // it is the ledger that could not be read.
   const reason:NarrationCandidateReason=error instanceof NarrationProviderError?narrationCandidateReason(error):'ledger_unavailable';
   throw new NarrationCandidateRouteError(narrationCandidateRefusal(error),reason,null);
  }
 }

 /** The closed query of the adjunct reads. */
 #query(value:unknown,projectId:string):{limit?:number;cursor?:string|null}{
  if(value===undefined||value===null)return {};
  if(typeof value!=='object'||Array.isArray(value))throw new AgentRouteError('INVALID_REQUEST');
  const record=value as Record<string,unknown>;
  if(Object.keys(record).some(key=>!['project_id','limit','cursor'].includes(key)))throw new AgentRouteError('INVALID_REQUEST');
  if(record['project_id']!==undefined&&(typeof record['project_id']!=='string'||record['project_id']!==projectId))throw new AgentRouteError('INVALID_REQUEST');
  const out:{limit?:number;cursor?:string|null}={};
  if(record['limit']!==undefined){
   if(!Number.isSafeInteger(record['limit'])||(record['limit'] as number)<1||(record['limit'] as number)>64)throw new AgentRouteError('INVALID_REQUEST');
   out.limit=record['limit'] as number;
  }
  if(record['cursor']!==undefined&&record['cursor']!==null){
   if(typeof record['cursor']!=='string')throw new AgentRouteError('INVALID_REQUEST');
   out.cursor=record['cursor'];
  }
  return out;
 }

 /** The frozen cover of a packaging attempt, or the request exactly as it was.
  *
  * A task carries a cover only when it IS the packaging attempt of a run that
  * accepted a cover: the cover stage's next attempt. Every other task of that run is
  * the task it always was — the first assembly must not claim a cover it does not
  * have — and a run without an accepted cover has no cover at all, so the old chain
  * delivers. The frozen fact is derived HOST-side from the accepted decision, the
  * trusted confirmation and the live candidate set: no request names a candidate, a
  * path or a digest, and the fact is written into the durable job input by the
  * reservation that follows. */
 async #frozenCoverBinding(request:TaskPrepare,principalId:string):Promise<TaskPrepare>{
  // A delivery task inherits a cover only from the exact committed supplement that
  // currently owns the active pointer. The public task.prepare boundary rejects a
  // caller-supplied binding before this method, so this is a Host-only derivation.
  if(request.kind==='render_snapshot'){
   const active=this.#host.revisions.activeCommit(request.project_id);
   if(!active||active.engine!=='openfilm'||request.snapshot_id!==active.snapshot_id||request.source_digest!==active.source_digest
    ||request.base_revision!==active.revision)return request;
   const transaction=this.#host.revisions.projectTransaction(active.transaction_id);
   if(!transaction||transaction.state!=='committed'||transaction.kind!=='snapshot_publish')return request;
   let supplement:Record<string,unknown>;
   try{supplement=JSON.parse(transaction.request_json) as Record<string,unknown>;}catch{return request;}
   if(supplement.format!=='narralens.cover-supplement-request@1'||supplement.project_id!==request.project_id
    ||supplement.run_id!==request.execution.run_id||typeof supplement.cover_binding!=='object'||supplement.cover_binding===null)return request;
   const coverBinding=supplement.cover_binding as {format?:unknown;document?:unknown;digest?:unknown};
   if(coverBinding.format!=='narralens.project-cover-binding@1'||typeof coverBinding.document!=='string'||typeof coverBinding.digest!=='string')
    throw new ProductError('REVISION_CONFLICT','Committed cover supplement is malformed');
   try{
    const frozen=readFrozenProjectCover({document:coverBinding.document,digest:coverBinding.digest});
    if(frozen.project_id!==request.project_id
     ||frozen.run_id!==request.execution.run_id)throw new ProductError('REVISION_CONFLICT','Committed cover supplement does not match the delivery task');
   }catch(error){if(error instanceof ProductError)throw error;throw new ProductError('REVISION_CONFLICT','Committed cover supplement is malformed');}
   return {...request,cover_binding:coverBinding as NonNullable<TaskPrepare['cover_binding']>};
  }
  if(request.kind!=='assemble_draft'||request.execution.step_id!=='cover')return request;
  // The issuing permission is SEPARATE from the read root: stopping the issuing stops
  // the new derivation only. The read root, the old Jobs and their frozen media stay.
  if(!this.#coverRoots.may_issue)return request;
  const frozen=await freezeAdoptedProjectCover({repository:this.#workflowRepository,project_id:request.project_id,
   run_id:request.execution.run_id,principal_id:principalId,private_candidate_root:this.#coverRoots.read_root,
   private_candidate_roots:this.#coverRoots.read_roots});
  if(frozen===null)return request;
  return {...request,cover_binding:projectCoverBinding(frozen)};
 }

 async handleWorkbenchSession(request:IncomingMessage,response:ServerResponse){if(await this.workbenchSessions?.handle(request,response))return true;if(await this.#localAssetsHttp?.handle(request,response))return true;if(await this.#reviewMedia.handle(request,response))return true;if(await this.#deliveryHttp.handle(request,response))return true;return this.#workbenchRead.handle(request,response);}
 nativeSourceRootFor(projectId:string){return this.nativeWorkspaces.rootFor(projectId).then(root=>root.value);}
 closeAfterNative(){return this.nativeWorkspaces.disposeAfterNative();}
 leaseReaperExclusions(){return [...this.creation.pending().map(row=>row.job_id),...(this.#tasks?.leaseReaperExclusions()??[]),...(this.#previews?.exclusions()??[])];}
 async recoverBeforeGeneric(){await this.worker.recoverBeforeGeneric();await this.#source?.recoverBeforeGeneric();this.#tasks?.recoverBeforeGeneric();await this.#previews?.recoverBeforeGeneric();await this.#capabilities?.initialize();}
 start(){this.worker.start();this.#tasks?.start();this.#previews?.start();}
 productionReadiness(){return this.#capabilities?.readiness()??{available:false,reason:"no_personal_producers_registered"};}
 productionCapabilities(){const status=this.productionReadiness();return (this.#capabilities?.descriptors()??[]).map(c=>({id:c.id.replaceAll('.','_'),version:c.version,state:status.available?"available" as const:"blocked" as const,reason:status.reason}));}
 close(){this.createdWorkbench.close();this.workbenchSessions?.close();return this.#closing??=this.#closeSequence();}
 /** The close order is a sequence, not a race: the worker, then the task chain and its
  * processor, then the registry it reads its bytes from, then the native lifecycle. */
 async #closeSequence():Promise<void>{
  this.#capabilities?.close();
  await this.worker.close();
  await this.#previews?.close();
  if(this.#source)await this.#source.close();else await this.#runAuthority.close();
  await this.#tasks?.close();
  await this.nativeObservation.close();
  await this.localAssets?.close();
  await this.nativeWorkspaces.close();
 }
}
