// Runtime DTOs derived from approved CP-A0. Freeze provenance: docs/execution/A/contract-freeze.json.
export type Meta = { "idempotency_key": string; "correlation_id": string };
export type Ref = { "id": string; "version": number; "sha256": string };
import type {ConversationVideoBrief} from './conversation-video-brief-types.js';
export type ShortFilmBrief = { "topic": string; "audience": string; "duration_seconds": number; "tone": "explanatory" | "documentary" | "tutorial"; "local_asset_ids": Array<string>; "narration_asset_id": (string | null); "concept_summary": string; "content_brief": ContentBrief };
export type ResearchBrief = Omit<ShortFilmBrief, 'duration_seconds'> & { intake_profile: 'chaptered_research'; duration_seconds: number | null; conversation_content: ConversationVideoBrief; conversation_digest: string };
export type Brief = ShortFilmBrief | ResearchBrief;
export type IntakePut = { "meta": Meta; "intake_id": (string | null); "base_version": number; "brief": Brief };
export type Intake = { "creation_decision"?: Decision; "intake_id": string; "version": number; "brief": Brief; "brief_sha256": string; "confirmed": boolean; "next_actions": Array<string>; "questions": Array<Question>; "current_answers": Array<QuestionAnswer> };
export type DecisionInput = { "meta": Meta; "intake_id": string; "intake_version": number; "brief_sha256": string; "choice": "confirm_brief" | "reject_brief" };
export type Decision = { "decision_id": string; "intake_id": string; "intake_version": number; "brief_sha256": string; "choice": "confirm_brief" | "reject_brief"; "issued_at": string; "expires_at": string };
export type CreateProject = { "meta": Meta; "intake_id": string; "intake_version": number; "decision_id": string };
export type ProjectRead = { "project_id": string };
export type JobRead = { "project_id": string; "job_id": string };
export type JobCancel = { "meta": Meta; "project_id": string; "job_id": string; "execution": ExecutionBinding };
export type JobReceipt = { "job_id": string; "project_id": string; "state": "queued" | "running" | "cancel_requested" | "succeeded" | "failed" | "cancelled" | "attention" | "completed_after_cancel"; "attempt": number; "snapshot_id": (string | null); "result_ref": (Ref | null); "next_actions": Array<string>; "execution": (ExecutionBinding | null); "bootstrap": (BootstrapResult | null) };
export type ScriptParagraph = { "paragraph_id": string; "text": string };
export type StoryboardShot = { "shot_id": string; "paragraph_id": string; "asset_id": (string | null); "duration_frames": number; "caption": string; "concept_text": string };
/** One independent subtitle cue: a whole-film absolute frame interval [start_frame, end_frame)
 * at 30fps, with its own text. It is a planned interval, never a speech alignment claim. */
export type SubtitleCue = { "cue_id": string; "paragraph_id": string; "start_frame": number; "end_frame": number; "text": string };
export type Script = { "kind": "script"; "paragraphs": Array<ScriptParagraph> };
export type Storyboard = { "kind": "storyboard"; "fps": 30; "shots": Array<StoryboardShot>; "subtitle_cues"?: Array<SubtitleCue>; "explainer_scenes"?: Array<ExplainerScene> };
export type ArtifactContent = (Script | Storyboard);
export type ArtifactPut = { "meta": Meta; "project_id": string; "artifact_id": (string | null); "base_version": number; "input_digest": string; "content": ArtifactContent; "input_refs": Array<Ref> };
export type Artifact = { "project_id": string; "ref": Ref; "input_digest": string; "content": ArtifactContent; "created_at": string; "input_refs": Array<Ref> };
/** The frozen cover fact of a task, in its own strict version.
 *
 * `document` is the canonical JSON of the frozen binding and `digest` is the digest of
 * that document, so the fact that is frozen is provable without a second vocabulary for
 * the cover. The field is OPTIONAL: a task without it is exactly the task it always was,
 * and an old request keeps its JSON, its digest and its idempotency. */
export type CoverBinding = { "format": "narralens.project-cover-binding@1"; "document": string; "digest": string };
export type TaskPrepare = { "meta": Meta; "project_id": string; "kind": "assemble_draft" | "render_snapshot"; "input_refs": Array<Ref>; "snapshot_id": (string | null); "base_revision": number; "source_digest": string; "execution": ExecutionBinding; "use_host_render_defaults"?: true; "cover_binding"?: CoverBinding; "render_spec": (RenderSpec | null) };
export type Context = { "project_id": string; "origin": "created" | "migrated"; "project_revision": number; "control_revision": number; "snapshot_id": string; "source_digest": string; "workflow_revision": number; "selection_version": number; "current_selection": (Selection | null); "active_jobs": Array<JobReceipt>; "artifacts": Array<Ref>; "capabilities": Array<string>; "next_actions": Array<string>; "active_run": (WorkflowRun | null); "native_ack": (NativeAck | null); "native_sync": "pending" | "loaded" | "unknown" };
export type Event = { "event_id": number; "project_id": string; "workflow_revision": number; "entity_type": "task" | "artifact" | "decision" | "job" | "project" | "health"; "entity_id": string; "entity_version": number; "attempt": number; "state": string; "observed_at": string; "run_id": (string | null); "plan_version": (1 | null); "input_digest": (string | null) };
export type EventSnapshot = { "context": Context; "cursor": string; "oldest_retained_event_id": number; "snapshot_event_id": number; "filter_digest": string; "instance_generation": number };
export type HealthMetric = { "value": (number | null); "unit": "percent" | "bytes" | "count"; "source": "os" | "worker" | "unavailable"; "observed_at": string };
export type ServiceHealth = { "service_id": string; "state": "starting" | "ready" | "degraded" | "stopped" | "unknown"; "ownership": "owned" | "shared"; "sampled_at": string; "expires_at": string; "reason": string; "metrics": Array<HealthMetric> };
export type HealthRead = { "services": Array<ServiceHealth>; "sample_interval_ms": 5000; "stale_after_ms": 15000 };
export type Capability = { "id": string; "version": 1; "state": "available" | "blocked" | "unverified"; "reason": string };
export type Instance = { "instance_id": string; "generation": number; "api_version": "agent.v1"; "contract_version": "cp-a0-r4" | "cp-a0-r4+personal-v1" | "cp-a0-r4+research-intake-v1" | "cp-a0-r4+research-v1" | "cp-a0-r4+chapter-feedback-v1" | "cp-a0-r4+research-partition-v1"; "capabilities": Array<Capability>; "health": "ready" | "degraded" | "starting" };
export type PrepareChange = { "meta": Meta; "project_id": string; "materialization_id": string; "base_revision": number; "source_digest": string; "selection_version": number; "execution": ExecutionBinding };
export type Change = { "impact_id": string; "project_id": string; "materialization_id": string; "base_revision": number; "control_revision": number; "source_digest": string; "selection_version": number; "plan_sha256": string; "target_snapshot_id": string; "expires_at": string; "state": "active" | "consumed" | "expired" | "revoked"; "summary": string };
export type ApproveChange = { "meta": Meta; "project_id": string; "impact_id": string; "plan_sha256": string; "choice": "approve" | "reject" };
export type Approval = { "approval_id": string; "project_id": string; "impact_id": string; "plan_sha256": string; "expires_at": string; "state": "active" | "consumed" | "rejected" | "revoked" };
export type ApplyChange = { "meta": Meta; "project_id": string; "impact_id": string; "approval_id": string; "base_revision": number; "source_digest": string; "execution": ExecutionBinding };
export type Applied = { "project_id": string; "transaction_id": string; "project_revision": number; "snapshot_id": string; "source_digest": string; "replayed": boolean };
export type Delivery = { "project_id": string; "snapshot_id": string; "job_id": string; "state": "preparing" | "blocked" | "ready" | "failed"; "artifact_ref": (Ref | null); "qc": "pending" | "passed" | "blocked"; "download_ref": (string | null); "manifest": (DeliveryManifest | null) };
export type Error = { "schema_version": "agent.v1"; "correlation_id": string; "code": "INVALID_REQUEST" | "UNAUTHORIZED" | "ORIGIN_REJECTED" | "NOT_FOUND" | "REVISION_CONFLICT" | "IDEMPOTENCY_CONFLICT" | "TARGET_LOCKED" | "IMPACT_REQUIRED" | "IMPACT_STALE" | "APPROVAL_REQUIRED" | "CAPABILITY_UNAVAILABLE" | "HOST_RESOURCE_EXHAUSTED" | "CURSOR_EXPIRED" | "INTERNAL_ERROR" | "PAYLOAD_TOO_LARGE" | "RUN_SCOPE_REQUIRED" | "RUN_GATE_BLOCKED" | "RUN_PLAN_STALE" | "REVIEW_STALE" | "NATIVE_ACK_STALE" | "PROVIDER_RESULT_UNKNOWN"; "http_status": 400 | 401 | 403 | 404 | 409 | 423 | 428 | 503 | 410 | 500 | 413; "message": string; "retryable": boolean; "next_actions": Array<string> };
export type Selection = { "selection_id": string; "selection_version": number; "project_revision": number; "shot_ids": Array<string>; "start_frame": number; "end_frame_exclusive": number };
export type WorkflowNode = { "node_id": string; "state": "pending" | "running" | "waiting_user" | "succeeded" | "failed" | "cancelled" | "stale" | "unknown"; "reason": string; "input_refs": Array<Ref>; "output_refs": Array<Ref>; "job_id": (string | null); "attempt": number; "dependencies": Array<string>; "allowed_actions": Array<string> };
export type Workflow = { "project_id": string; "workflow_revision": number; "nodes": Array<WorkflowNode>; "next_actions": Array<string> };
export type MaterialStrategy = { "mode": "authorized_local_only"; "asset_ids": Array<string>; "rights_refs": Array<Ref>; "narration_asset_id": (string | null); "selection_notes": string };
export type StyleDirection = { "style_id": string; "version": number; "visual_direction": string; "voice_direction": string; "subtitle_direction": string; "style_digest": string };
export type ContentBrief = { "script_ref": (Ref | null); "material_strategy": MaterialStrategy; "style": StyleDirection };
export type IntakeRead = { "intake_id": string };
export type QuestionChoice = { "choice_id": string; "label": string };
export type Question = { "question_id": string; "version": number; "intake_id": string; "intake_version": number; "input_digest": string; "prompt": string; "kind": "text" | "choice"; "choices": Array<QuestionChoice>; "skip_allowed": boolean; "state": "open" | "answered" | "skipped" | "stale" };
export type QuestionPut = { "meta": Meta; "intake_id": string; "expected_intake_version": number; "question_id": (string | null); "expected_question_version": number; "input_digest": string; "prompt": string; "kind": "text" | "choice"; "choices": Array<QuestionChoice>; "skip_allowed": boolean };
export type QuestionAnswerPut = { "meta": Meta; "intake_id": string; "expected_intake_version": number; "question_id": string; "question_version": number; "input_digest": string; "expected_answer_version": number; "action": "answer_text" | "answer_choice" | "skip"; "text": (string | null); "choice_id": (string | null); "source_message_ref": (string | null) };
export type QuestionAnswer = { "answer_id": string; "version": number; "intake_id": string; "intake_version": number; "question_id": string; "question_version": number; "input_digest": string; "action": "answer_text" | "answer_choice" | "skip"; "text": (string | null); "choice_id": (string | null); "source": "agent_conversation" | "driver_relay" | "trusted_ui"; "source_message_ref": (string | null); "authority": "content_only"; "state": "current" | "stale"; "supersedes_answer_id": (string | null); "recorded_at": string };
export type CreativeAnswerBinding = { "answer_id": string; "answer_version": number };
export type CreativeQuestionBinding = { "question_id": string; "question_version": number; "answer": (CreativeAnswerBinding | null) };
export type CreativeInputClosure = { "intake_id": string; "intake_version": number; "brief_sha256": string; "questions": Array<CreativeQuestionBinding> };
export type ContentDecisionRelay = { "meta": Meta; "project_id": (string | null); "intake_id": string; "intake_version": number; "input_digest": string; "request_id": string; "choice": "accept_content" | "revise_content" | "reject_content"; "source": "agent_conversation" | "driver_relay"; "source_message_ref": string };
export type ContentDecision = { "decision_id": string; "project_id": (string | null); "intake_id": string; "intake_version": number; "input_digest": string; "request_id": string; "choice": "accept_content" | "revise_content" | "reject_content"; "source": "agent_conversation" | "driver_relay"; "source_message_ref": string; "recorded_at": string; "authority": "content_only" };
export type BootstrapResult = { "project_id": string; "origin": "created" | "migrated"; "intake_ref": Ref; "initial_transaction_id": string; "initial_snapshot_id": string; "project_revision": number; "control_revision": number; "source_digest": string; "native_state": "unconfirmed" | "loaded"; "native_ack": (NativeAck | null) };
export type LegacyFixedWorkflowVersion = { "template_id": "local-short-film"; "template_version": 1; "execution_digest": "b70615d5ad4246caac7d0e770022429de5826831b222447e4be7637e4a07ca32"; "stage_ids": ["definition","sample","first_chapter","chapters","cover","delivery"]; "capability_ids": ["clip.prepare","snapshot.render","qc.inspect","delivery.package"]; "status": "published"; "composition": "fixed_a" };
export type PersonalFixedWorkflowVersion = { "template_id": "personal-short-film"; "template_version": 1; "execution_digest": "4359ab2f62a1fec87610dc02c9b13feb8177333f7638ad3e232339e80930311f"; "stage_ids": ["definition","sample","delivery"]; "capability_ids": ["clip.prepare","snapshot.render","qc.inspect","delivery.package"]; "status": "published"; "composition": "fixed_personal_v1" };
export type ResearchFixedWorkflowVersion = {template_id:'personal-research-film';template_version:1;execution_digest:'1ea58843a3acd145b36adca1038fcece4c72e239ce5cd0a668da665a6464961c';stage_ids:['definition','sample','first_chapter','chapters','delivery'];capability_ids:['clip.prepare','snapshot.render','qc.inspect','delivery.package'];status:'published';composition:'fixed_research_v1'};
export type FixedWorkflowVersion = LegacyFixedWorkflowVersion | PersonalFixedWorkflowVersion | ResearchFixedWorkflowVersion;
export type LegacyRunScope = { "project_id": string; "run_id": string; "plan_version": 1; "template_id": "local-short-film"; "template_version": 1; "execution_digest": "b70615d5ad4246caac7d0e770022429de5826831b222447e4be7637e4a07ca32"; "input_digest": string; "content_type": "short_film"; "style_ref": Ref; "capability_fingerprint": string; "allowed_actions": Array<"clip.prepare" | "snapshot.render" | "qc.inspect" | "delivery.package" | "change.prepare" | "change.apply">; "allow_paid": false; "allow_external_write": false; "allow_runtime_mutation": false };
export type PersonalRunScope = { "project_id": string; "run_id": string; "plan_version": 1; "template_id": "personal-short-film"; "template_version": 1; "execution_digest": "4359ab2f62a1fec87610dc02c9b13feb8177333f7638ad3e232339e80930311f"; "input_digest": string; "content_type": "short_film"; "style_ref": Ref; "capability_fingerprint": string; "allowed_actions": Array<"clip.prepare" | "snapshot.render" | "qc.inspect" | "delivery.package" | "change.prepare" | "change.apply">; "allow_paid": false; "allow_external_write": false; "allow_runtime_mutation": false };
export type ResearchStageInput = {script_ref:Ref;storyboard_ref:Ref;narration_asset_id:string};
export type ResearchChapterPartition = {"format": "narralens.chapter-partition@1"; chapters: Array<{ paragraph_ids: Array<string> }>};
export type ResearchInputs = {sample:ResearchStageInput;first_chapter:ResearchStageInput;chapters:ResearchStageInput;first_chapter_paragraph_ids:Array<string>;chapter_partition?:ResearchChapterPartition};
export type ResearchRunScope = Omit<PersonalRunScope,'template_id'|'execution_digest'|'content_type'> & {template_id:'personal-research-film';execution_digest:'1ea58843a3acd145b36adca1038fcece4c72e239ce5cd0a668da665a6464961c';content_type:'chaptered_research';research_inputs:ResearchInputs};
export type RunScope = LegacyRunScope | PersonalRunScope | ResearchRunScope;
export type RunAuthorization = { "authorization_id": string; "scope": RunScope; "scope_digest": string; "principal_id": string; "decision_id": string; "state": "active" | "revoked" | "expired"; "issued_at": string; "expires_at": string; "channel": "trusted_ui" };
export type ShortFilmRunPrepare = { "meta": Meta; "project_id": string; "intake_decision_id": string; "template_id": "local-short-film" | "personal-short-film"; "template_version": 1; "input_refs": Array<Ref>; "input_digest": string; "style_ref": Ref; "content_type": "short_film" };
export type RunPrepare = ShortFilmRunPrepare | (Omit<ShortFilmRunPrepare,'template_id'|'content_type'> & {template_id:'personal-research-film';content_type:'chaptered_research';research_inputs:ResearchInputs});
export type RunAuthorize = { "meta": Meta; "project_id": string; "run_id": string; "scope_digest": string; "choice": "authorize" | "reject" };
export type RunRead = { "project_id": string; "run_id": string };
export type RunCommand = { "meta": Meta; "project_id": string; "run_id": string; "expected_plan_version": 1; "run_scope_digest": string; "authorization_id": string };
export type RunGate = { "gate_id": string; "kind": "definition" | "sample" | "first_chapter" | "chapter_pack" | "cover" | "risk" | "qc" | "adoption"; "state": "pending" | "accepted" | "changes_requested" | "rejected" | "stale" | "blocked"; "chapter_id": (string | null); "review_package_id": (string | null); "decision_id": (string | null); "input_digest": string; "output_digest": (string | null); "reuse_of_gate_id": (string | null); "reason": string };
export type WorkflowRun = { "project_id": string; "run_id": string; "plan_version": 1; "workflow": FixedWorkflowVersion; "scope": RunScope; "scope_digest": string; "authorization": (RunAuthorization | null); "state": "ready" | "running" | "waiting_user" | "waiting_agent" | "waiting_resource" | "blocked" | "paused" | "reconciling" | "completed" | "failed" | "cancelled"; "gates": Array<RunGate>; "checkpoint_id": (string | null); "observed_at": string; "next_actions": Array<string> };
export type ExecutionBinding = { "run_id": string; "plan_version": 1; "step_id": string; "attempt": number; "input_digest": string; "run_scope_digest": string; "authorization_id": string };
export type RenderSpec = { "engine_id": "openfilm"; "engine_version": string; "config_digest": string; "width": number; "height": number; "fps_numerator": number; "fps_denominator": number; "container": "mp4"; "video_codec": "h264"; "audio_codec": "aac" };
export type ReviewPart = { "kind": "preview" | "narration" | "subtitles" | "shot_summary" | "rights_quality"; "artifact_ref": Ref; "download_ref": (string | null) };
export type ReviewPackage = { "project_id": string; "run_id": string; "plan_version": 1; "package_id": string; "version": number; "kind": "sample" | "first_chapter" | "chapter_pack" | "audio" | "cover"; "chapter_id": (string | null); "input_digest": string; "output_digest": string; "quality_digest": string; "parts": Array<ReviewPart>; "source_shot_ids": Array<string>; "selection_reason": string; "allowed_choices": Array<"accept" | "changes_requested" | "reject" | "accept_and_adopt">; "impact": (Change | null); "reuse_of_package_id": (string | null); "review_url": string; "state": "pending" | "accepted" | "changes_requested" | "rejected" | "stale"; "adoption_approval"?: Approval };
export type ReviewRead = { "project_id": string; "run_id": string; "package_id": string };
export type ReviewDecisionInput = { "meta": Meta; "project_id": string; "run_id": string; "package_id": string; "package_version": number; "plan_version": 1; "input_digest": string; "output_digest": string; "quality_digest": string; "choice": "accept" | "changes_requested" | "reject" | "accept_and_adopt"; "impact_id": (string | null); "plan_sha256": (string | null) };
export type ReviewDecision = { "decision_id": string; "project_id": string; "run_id": string; "package_id": string; "package_version": number; "input_digest": string; "output_digest": string; "quality_digest": string; "choice": "accept" | "changes_requested" | "reject" | "accept_and_adopt"; "principal_id": string; "channel": "trusted_ui"; "recorded_at": string; "approval": (Approval | null) };
export type NativeAck = { "project_id": string; "bridge_session_id": string; "instance_generation": number; "loaded_project_revision": number; "loaded_snapshot_id": string; "source_digest": string; "selection_version": number; "observed_at": string };
export type NativeAckInput = { "meta": Meta; "ack": NativeAck };
export type CursorClaims = { "principal_id": string; "project_id": string; "filter_digest": string; "instance_generation": number; "outbox_watermark": number; "issued_at": string; "expires_at": string; "key_id": string };
export type CursorRead = { "project_id": string; "filter_digest": string; "cursor": (string | null); "last_event_id": (string | null) };
export type QCItem = { "id": string; "status": "pass" | "warn" | "block" | "not_applicable"; "reason": string; "evidence_ref": (Ref | null) };
export type DeliveryManifest = { "delivery_id": string; "project_id": string; "snapshot_id": string; "source_digest": string; "render_spec": RenderSpec; "render_config_digest": string; "attempt": number; "media_ref": Ref; "ffprobe_ref": Ref; "full_decode_ref": Ref; "supplement_refs": Array<Ref>; "qc": Array<QCItem>; "published_at": string; "download_ref": string };
export type RegistryRoute = { "id": string; "method": "GET" | "POST"; "path": string; "tool": (string | null); "input": (string | null); "output": string; "scope": string; "owner": "main" | "bridge" | "product" | "media"; "businessProducer": "MAIN" | "BRIDGE" | "PRODUCT" | "MEDIA"; "protocolOwner": "BRIDGE"; "registrationOwner": "MAIN"; "production": "NOT_IMPLEMENTED"; "authChannel": "authenticated" | "trusted_ui" | "native_bridge"; "gatePolicy": "none" | "run_scope" | "prepare_only" | "safe_control" };
export type RegistryProtocol = { "baseline": string; "transport": "stdio"; "sdk": string; "sdkIntegrity": string; "license": "MIT"; "status": "METADATA_VERIFIED_NOT_INSTALLED_NOT_CLIENT_TESTED" };
export type RegistryResource = { "uri": string; "output": string; "source": string; "projection": (string | null) };
export type Registry = { "version": "cp-a0-r4"; "state": "REVIEW_CANDIDATE_NOT_FROZEN_NOT_RELEASED"; "apiPrefix": "/api/agent/v1"; "routes": Array<RegistryRoute>; "protocol": RegistryProtocol; "resources": Array<RegistryResource>; "eventStream": { "path": string; "input": "CursorRead"; "output": "Event"; "authChannel": "authenticated"; "production": "NOT_IMPLEMENTED" }; "deferred": Array<string>; "fixedWorkflow": FixedWorkflowVersion; "errorMapping": Array<{ "code": "INVALID_REQUEST" | "UNAUTHORIZED" | "ORIGIN_REJECTED" | "NOT_FOUND" | "REVISION_CONFLICT" | "IDEMPOTENCY_CONFLICT" | "TARGET_LOCKED" | "IMPACT_REQUIRED" | "IMPACT_STALE" | "APPROVAL_REQUIRED" | "CAPABILITY_UNAVAILABLE" | "HOST_RESOURCE_EXHAUSTED" | "CURSOR_EXPIRED" | "INTERNAL_ERROR" | "PAYLOAD_TOO_LARGE" | "RUN_SCOPE_REQUIRED" | "RUN_GATE_BLOCKED" | "RUN_PLAN_STALE" | "REVIEW_STALE" | "NATIVE_ACK_STALE" | "PROVIDER_RESULT_UNKNOWN"; "http_status": 400 | 401 | 403 | 404 | 409 | 423 | 428 | 503 | 410 | 500 | 413 }> };

export interface ApplicationPorts {
  "instance": (input: undefined) => Promise<Instance>;
  "intake.put": (input: IntakePut) => Promise<Intake>;
  "intake.confirm": (input: DecisionInput) => Promise<Decision>;
  "project.create": (input: CreateProject) => Promise<JobReceipt>;
  "context.read": (input: ProjectRead) => Promise<Context>;
  "artifact.put": (input: ArtifactPut) => Promise<Artifact>;
  "task.prepare": (input: TaskPrepare) => Promise<JobReceipt>;
  "job.read": (input: JobRead) => Promise<JobReceipt>;
  "job.cancel": (input: JobCancel) => Promise<JobReceipt>;
  "change.prepare": (input: PrepareChange) => Promise<Change>;
  "change.approve": (input: ApproveChange) => Promise<Approval>;
  "change.apply": (input: ApplyChange) => Promise<Applied>;
  "events.snapshot": (input: CursorRead) => Promise<EventSnapshot>;
  "health.read": (input: undefined) => Promise<HealthRead>;
  "delivery.read": (input: JobRead) => Promise<Delivery>;
  "workflow.read": (input: ProjectRead) => Promise<Workflow>;
  "intake.read": (input: IntakeRead) => Promise<Intake>;
  "question.put": (input: QuestionPut) => Promise<Question>;
  "question.answer": (input: QuestionAnswerPut) => Promise<QuestionAnswer>;
  "question.answer.ui": (input: QuestionAnswerPut) => Promise<QuestionAnswer>;
  "content.relay": (input: ContentDecisionRelay) => Promise<ContentDecision>;
  "workflow.run.prepare": (input: RunPrepare) => Promise<WorkflowRun>;
  "workflow.run.authorize": (input: RunAuthorize) => Promise<RunAuthorization>;
  "workflow.run.read": (input: RunRead) => Promise<WorkflowRun>;
  "workflow.run.start": (input: RunCommand) => Promise<WorkflowRun>;
  "workflow.run.pause": (input: RunCommand) => Promise<WorkflowRun>;
  "workflow.run.resume": (input: RunCommand) => Promise<WorkflowRun>;
  "workflow.run.cancel": (input: RunCommand) => Promise<WorkflowRun>;
  "review.read": (input: ReviewRead) => Promise<ReviewPackage>;
  "review.decide": (input: ReviewDecisionInput) => Promise<ReviewDecision>;
  "editor.native.ack": (input: NativeAckInput) => Promise<NativeAck>;
  /* NL-013 D-05/D-06 · chapter feedback. The two read routes are also exposed read-only
   * over MCP; create and resolve stay trusted-UI only and have no MCP tool. */
  "chapter.index.read": (input: ChapterIndexReadInput) => Promise<ChapterIndexRead>;
  "feedback.read": (input: FeedbackReadInput) => Promise<FeedbackRead>;
  "feedback.create": (input: FeedbackCreateInput) => Promise<FeedbackCreateOutput>;
  "feedback.resolve": (input: FeedbackResolveInput) => Promise<FeedbackResolveOutput>;
}

/** NL-004 deterministic source. Legacy geometry uses integer centipixels; imported SVG is parsed static XML/CSS, never arbitrary HTML/JS. */
export type ExplainerRect = {kind:'rect';x:number;y:number;width:number;height:number;fill:string};
export type ExplainerText = {kind:'text';x:number;y:number;font_size:number;text:string;fill:string;anchor:'start'|'middle'|'end'};
export type ExplainerLine = {kind:'polyline';points:Array<[number,number]>;stroke:string;stroke_width:number};
/** Pinned DataMagic source with closed editable props. Row IDs bind existing reveal_steps;
 * there is no second clock or arbitrary component/HTML input. Values remain integer wire units. */
export type ExplainerRankedRecipe = {kind:'datamagic_ranked';source_ref:string;title:string;question:string;takeaway:string;metric_label:string;unit:string;maximum:number;value_scale:number;accent?:string;rows:Array<{row_id:string;label:string;value:number;caption:string}>};
export type ExplainerSvgGroup = {kind:'svg_group';svg:string;view_box:string;source_ref:string;backend:'observable_plot'|'archify'|'excalidraw'|'ztd_charts'|'lucide'|'narralens_authored';backend_version:string;source_sha256:string;output_sha256:string;license:string;reveal_group_ids:string[]};
export type ExplainerLayer = {layer_id:string;claim_ids:string[];primitives:Array<ExplainerRect|ExplainerText|ExplainerLine|ExplainerSvgGroup|ExplainerRankedRecipe>};
export type ExplainerSource = {source_id:string;sha256:string;kind:'verified_data'|'analysis_framework';label:string};
export type ExplainerClaim = {claim_id:string;kind:'fact'|'analysis';source_ids:string[]};
export type ExplainerReveal = {start_frame:number;end_frame:number;layer_id:string;group_id?:string} & ({action:'show'|'draw'|'highlight'|'unit_reveal';translation?:never}|{action:'translate';group_id:string;translation:{dx:number;dy:number}});
export type ExplainerScene = {scene_id:string;shot_id:string;paragraph_id:string;duration_frames:number;fps:30;design_width:1920;design_height:1080;recipe:'comparison_v1'|'conditional_chain_v1'|'logistics_handdrawn_v1';coordinate_unit:'centipixel';sources:ExplainerSource[];claims:ExplainerClaim[];layers:ExplainerLayer[];reveal_steps:ExplainerReveal[];timing_binding?:{narration_sha256:string;shot_start_frame:number;subtitle_cues_sha256:string}};

/* -------------------------------------------------------------------------------------- */
/* NL-013 D-05/D-06 · the chapter feedback workflow                                        */
/* -------------------------------------------------------------------------------------- */

/** The stable identity half of a feedback anchor.
 *
 * Exactly one id, plus an optional half-open sub-range *inside* the shot, counted from
 * the shot's own first frame — so the sub-range travels with the shot when the shot moves.
 * The client never names a frame range of its own: the Host computes the observed range
 * from the committed snapshot. */
export type FeedbackAnchorTarget =
  | { "format": "narralens.feedback-anchor-target@1"; "kind": "chapter"; "chapter_key": string }
  | { "format": "narralens.feedback-anchor-target@1"; "kind": "paragraph"; "paragraph_id": string }
  | { "format": "narralens.feedback-anchor-target@1"; "kind": "shot"; "shot_id": string; "offset_start_frame"?: number; "offset_end_frame_exclusive"?: number }
  | { "format": "narralens.feedback-anchor-target@1"; "kind": "scene"; "scene_id": string; "offset_start_frame"?: number; "offset_end_frame_exclusive"?: number };

/** Why a chapter revision's facts could not be projected. The closed set of §2. */
export type ChapterIndexRefusalReason =
  | "source_missing"
  | "duplicate_id"
  | "ambiguous_membership"
  | "frame_conflict"
  | "version_incompatible"
  | "invalid_facts";

/** Why an anchor no longer names what it named. The closed set of §2. */
export type AnchorStaleReason =
  | ChapterIndexRefusalReason
  | "project_mismatch"
  | "not_found"
  | "invalid_target"
  | "target_out_of_range"
  | "chapter_partition_missing";

export type ChapterShotEntry = { "shot_id": string; "paragraph_id": string; "clip_ids": Array<string>; "start_frame": number; "end_frame_exclusive": number; "scene_id": (string | null) };
export type ChapterParagraphEntry = { "paragraph_id": string; "chapter_key": (string | null); "shot_ids": Array<string>; "start_frame": number; "end_frame_exclusive": number };
export type ChapterEntry = { "chapter_key": string; "ordinal": number; "paragraph_ids": Array<string>; "shot_ids": Array<string>; "scene_ids": Array<string>; "start_frame": number; "end_frame_exclusive": number; "contiguous": boolean };
export type ChapterIndex = { "format": "narralens.chapter-index@1"; "project_id": string; "snapshot_id": string; "source_digest": string; "revision": number; "fps": number; "frame_count": number; "chapters": Array<ChapterEntry>; "paragraphs": Array<ChapterParagraphEntry>; "shots": Array<ChapterShotEntry>; "unassigned_paragraph_ids": Array<string>; "consumer_graph": "present" | "absent" };

/** The frozen wire response of `chapter.index.read`: a discriminated union. */
export type ChapterIndexRead =
  | { "status": "ready"; "project_id": string; "run_id": string; "project_revision": number; "snapshot_id": string; "source_digest": string; "index": ChapterIndex }
  | { "status": "refused"; "project_id": string; "run_id": string; "reason": ChapterIndexRefusalReason };

/** The immutable fact of one feedback. There is no mutable status on the wire: the
 * state is derived from the presence of a resolution fact. */
export type FeedbackFact = { "feedback_id": string; "project_id": string; "run_id": string; "snapshot_id": string; "source_digest": string; "revision": number; "target": FeedbackAnchorTarget; "observed_start_frame": number; "observed_end_frame_exclusive": number; "body": string; "created_by": string; "created_at": string };
/** The immutable fact of one resolution. At most one exists per feedback. */
export type FeedbackResolution = { "resolution_id": string; "project_id": string; "feedback_id": string; "resolved_by": string; "resolved_at": string; "note": (string | null) };
export type FeedbackItem = { "feedback": FeedbackFact; "resolution": (FeedbackResolution | null) };
export type AnchorSegmentWire = { "start_frame": number; "end_frame_exclusive": number; "shot_ids": Array<string> };
/** The wire projection of the Host anchor resolver. It never carries the resolver's
 * internal detail string, a path, SQL or an exception. */
export type AnchorResolutionWire =
  | { "state": "resolved"; "feedback_id": string; "chapter_key": (string | null); "chapter_ordinal": (number | null); "paragraph_ids": Array<string>; "shot_ids": Array<string>; "scene_ids": Array<string>; "clip_ids": Array<string>; "start_frame": number; "end_frame_exclusive": number; "segments": Array<AnchorSegmentWire>; "envelope_relocated": boolean; "same_source_digest": boolean }
  | { "state": "stale"; "feedback_id": string; "reason": AnchorStaleReason };
/** The read-time projection of one feedback. It is never written back to the fact. */
export type FeedbackCurrentProjection = { "snapshot_id": string; "project_revision": number; "source_digest": string; "anchor_resolution": AnchorResolutionWire };
export type FeedbackReadItem = { "item": FeedbackItem; "current_projection": FeedbackCurrentProjection };
export type FeedbackRead = { "items": Array<FeedbackReadItem>; "next_after_feedback_id": (string | null) };

export type ChapterIndexReadInput = { "project_id": string; "run_id": string };
export type FeedbackCreateInput = { "meta": Meta; "project_id": string; "run_id": string; "snapshot_id": string; "source_digest": string; "revision": number; "target": FeedbackAnchorTarget; "body": string };
export type FeedbackReadInput = { "project_id": string; "run_id"?: (string | null); "after_feedback_id"?: (string | null); "limit"?: (number | null) };
export type FeedbackResolveInput = { "meta": Meta; "project_id": string; "feedback_id": string; "resolution_note"?: (string | null) };
export type FeedbackCreateOutput = { "item": FeedbackItem };
export type FeedbackResolveOutput = { "item": FeedbackItem };
