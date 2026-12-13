import {validateNativeEntry} from '../../contracts/owned-projects.js';
import {PersonalRunControl} from '../observation/PersonalRunControl.js';
import {createJobCancelPort} from '../observation/JobCancelControl.js';
import { WorkflowRoutePanel } from '../observation/WorkflowRoutePanel.js';
import {ClipEditRequestPanel,clipLabel} from './ClipEditRequestPanel.js';
import {DeliveryCard} from '../observation/DeliveryCard.js';
import type {NativeWorkbenchProjection} from '../../contracts/created-workbench.js';
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ComparisonReplayResponseV1, WorkbenchProjectionV1 } from "../../contracts/wave3-types.js";
import type { ImpactSpecV1 } from "../../contracts/wave2-types.js";
import type {
  Context,
  FeedbackAnchorTarget,
  FeedbackFact,
  HealthRead,
  ReviewDecision,
  ReviewPackage,
  ReviewPart,
  Workflow,
  WorkflowRun,
} from "../../contracts/agent-driven-types.js";
import { GatewayApiClient, GatewayApiError, MAX_INLINE_REVIEW_BYTES, sha256Hex } from "./GatewayApiClient.js";
import { PlaybackClock, SelectionStore, WorkbenchStore, type SelectionContext } from "./stores.js";
import { SelectionCoordinator, clipOf, frameFromNativeSeconds } from "./SelectionCoordinator.js";
import {
  AgentWorkbenchClient,
  unavailableReason,
  type LocalAssetCandidate,
  type LocalAssetInventoryItem,
  type LocalAssetRegistrationRequest,
} from "../agent-workbench-client.js";
// The prepared-preview DTOs come from the public contract, not from the app and not
// from the host: there is one definition and the app checks against it.
import type {
  PreparedPreviewMediaFactsV1,
  PreviewMediaDescriptorV1,
} from "../../contracts/prepared-preview.js";
import { WorkflowTopBar } from "../observation/WorkflowTopBar.js";
// NL-013 D-06: the chapter locator and the feedback panel, mounted in the existing
// observation layout. They add no timeline, no player and no second workbench.
import { ChapterLocator, type ChapterLocatorFrameScope } from "../observation/ChapterLocator.js";
import { FeedbackAnchorPanel } from "../observation/FeedbackAnchorPanel.js";
import type { CoverCandidateDescriptorV1, CoverCandidateDescriptorV1Entry, CoverSupplementReceiptV1 } from "../../contracts/cover-candidate.js";
import { CreativeReviewPanel, reviewAdoptionState, type AdoptionFacts } from "../observation/CreativeReviewPanel.js";
import { LocalAssetRegistrationPanel } from "../observation/LocalAssetRegistrationPanel.js";
import { NativeSyncIndicator, nativeSyncState } from "../observation/NativeSyncIndicator.js";
import { PreparedTextView } from "../observation/content-views.js";
import { SystemControlPanel } from "../system/SystemControlPanel.js";
// The observation and system surfaces are mounted in the panel, so their styles travel
// with the panel's own bundle.
import "../observation/observation.css";
import "../system/system.css";

/**
 * The M5 panel (Wave 3 `01` §5–§6, `04` §1).
 *
 * It is the DirectorPane, the LockControls, the InspectorHistoryDrawer, the
 * MaterializationStatus and the ImpactReview, drawn in one column on the right of the
 * Studio's own page. The native timeline, the player and the inspector stay the
 * Studio's: this panel never draws a frame×track grid, and the only timeline is the
 * native one.
 *
 * Every state word in `01` §6 has a rendering here, and every error code has a *next
 * step* the operator can take. A failure never throws away the draft, and a permanent
 * condition never offers a button that pretends to repair it.
 */
export interface M5PanelProps {
  readonly client?: GatewayApiClient;
  readonly targetProjectId?: string;
  /**
   * The workbench observation client.
   *
   * When it is absent — or when the Host has no producer for what it asks for — the
   * observation surfaces say so and show nothing. They never show a plausible stand-in.
   */
  readonly ui?: AgentWorkbenchClient;
}

/** The state of the one prepared-preview slot. */
interface PreparedPreview {
  readonly part: ReviewPart;
  readonly descriptor: PreviewMediaDescriptorV1;
  /**
   * The object URL of the verified bytes. It is revoked when the slot is left.
   *
   * It is `null` for a text or JSON product: those are shown as text, never as media.
   */
  readonly url: string | null;
  /** The decoded text of a text or JSON product. */
  readonly text: string | null;
  readonly label: string;
}

/**
 * What the cover package request answered, as the panel shows it.
 *
 * It is the receipt of the request and nothing more: the package the Host published,
 * the generation the Host derived from the run's own review history, and the candidates
 * that package names. It is not a decision, not an adoption and not a commit, and the
 * panel never says it is.
 */
interface CoverRequestReceipt {
  readonly status: "done" | "refused";
  /** What the panel says about the request, in the operator's own words. */
  readonly message: string;
  /** The package the Host published, when the request was answered. */
  readonly package_id?: string;
  /** The generation the Host derived for this request. */
  readonly generation?: number;
  /** The candidate set the published package names. */
  readonly candidate_set_id?: string;
  /** The candidates of that set, when they could be read. */
  readonly covers: ReadonlyArray<CoverCandidateDescriptorV1Entry>;
}

/**
 * The opaque token of a controlled media reference.
 *
 * The frozen `ReviewPart.download_ref` is a token, not a path and not a URL. An
 * arbitrary address is never turned into one by taking its tail: only the token itself
 * is followed, and only through this instance's own controlled route.
 */
const CONTROLLED_REF = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/;

/**
 * How far the native timeline may report and still be "the same place".
 *
 * The Studio reports a few times a second, and a report of the same value is not a user
 * action. A frame at thirty frames a second is a thirtieth of a second, so a smaller
 * difference than that is the same place.
 */
const NATIVE_EPSILON = 0.05;

/**
 * Why the local-asset read failed, told truthfully.
 *
 * An expired candidate or an expired cursor is its own case: the Host answered `410`,
 * and the operator has to refresh rather than retry.
 */
function localAssetFailure(reason: unknown): string {
  if (isExpired(reason)) {
    return "候选或游标已过期：请刷新候选与清单。";
  }
  return unavailableReason(reason);
}

/** Whether the Host said that the candidate or the cursor has expired. */
function isExpired(reason: unknown): boolean {
  return reason instanceof GatewayApiError && reason.status === 410;
}

/** The next step for each error the Host can answer with. */
export function nextStepFor(code: string): string {
  switch (code) {
    case "REVISION_CONFLICT":
    case "SOURCE_CHANGED":
      return "基线已变化：草稿仍在，请重新加载并重新计算影响。";
    case "UNSUPPORTED_EDIT":
    case "MISSING_ASSET":
    case "INVALID_MEDIA":
      return "当前条件不满足，暂不可采用；草稿仍在。";
    case "TARGET_LOCKED":
      return "存在锁：请先查看锁的类型与原因，再显式释放属于本机的锁。";
    case "IMPACT_REQUIRED":
    case "IMPACT_STALE":
      return "影响已过期或缺失：请重新计算影响并再次确认。";
    case "HOST_RESOURCE_EXHAUSTED":
    case "ENGINE_UNAVAILABLE":
      return "服务暂时不可用：草稿仍在，可手动重试。";
    case "PROJECT_ATTENTION_REQUIRED":
      return "工程需要人工处理：这是终态，没有可自行修复的入口。";
    case "IDEMPOTENCY_KEY_CONFLICT":
      return "同一请求键已用于其他内容：请显式新建一次请求。";
    default:
      return "草稿仍在，可修正后重试。";
  }
}

/**
 * The three proxy streams the panel previews.
 *
 * They are the M5C fixtures, served by the Gateway from the fixture directory. The panel
 * names them; it never invents a picture to stand in for a video.
 */
const PROXY_MEDIA = ["proxy-a.mp4", "proxy-b.mp4", "proxy-c.mp4"] as const;

/** The creative names of the five review parts. */
const PART_LABEL: Readonly<Record<ReviewPart["kind"], string>> = {
  preview: "画面",
  narration: "旁白",
  subtitles: "字幕",
  shot_summary: "镜头摘要",
  rights_quality: "来源与质量",
};

/**
 * The media facts each review part carries (CR-R1-001 §8).
 *
 * A preview is a video, the narration is audio, the subtitle track is text, and the
 * shot summary and the rights/quality report are JSON. A part whose media facts are of
 * another kind is a different product, and it is refused.
 */
const PART_MEDIA_KIND: Readonly<Record<ReviewPart["kind"], PreparedPreviewMediaFactsV1["kind"]>> = {
  preview: "video",
  narration: "audio",
  subtitles: "text",
  shot_summary: "json",
  rights_quality: "json",
};

/**
 * The content types each media kind may have.
 *
 * The list is closed: HTML is not one of them, and a script is never one of them.
 */
const ALLOWED_CONTENT_TYPE: Readonly<Record<PreparedPreviewMediaFactsV1["kind"], RegExp>> = {
  video: /^video\/[A-Za-z0-9.+-]+$/,
  audio: /^audio\/[A-Za-z0-9.+-]+$/,
  text: /^text\/(vtt|plain)$/,
  json: /^application\/(json|[A-Za-z0-9.+-]+\+json)$/,
};

/**
 * Why a prepared part may not be previewed, or `null` when it may.
 *
 * The order is the contract's: the identity of the package and the part first, then the
 * package's own digest, then the product's own digest and length, then the media facts,
 * and only then the comparison with the workbench's one clock. A missing fact is a
 * refusal, never a guess.
 *
 * `expectedPackageDigest` is the Host's own canonical digest of the package document,
 * taken from the artifact reference the context carries for that package. It is `null`
 * when the context does not carry it — and then the app fails closed rather than
 * pretending the digest is bound.
 */
function refusePreview(
  descriptor: PreviewMediaDescriptorV1,
  packageDocument: ReviewPackage,
  part: ReviewPart,
  clockFps: { readonly num: number; readonly den: number },
  expectedPackageDigest: string | null,
): string | null {
  if (descriptor.project_id !== packageDocument.project_id) return "这份描述属于另一工程。";
  if (descriptor.run_id !== packageDocument.run_id) return "这份描述属于另一次运行。";
  if (descriptor.package_id !== packageDocument.package_id) return "这份描述属于另一个内容包。";
  if (descriptor.package_version !== packageDocument.version) return "这份描述属于另一个版本的包。";
  // The descriptor carries the *complete* part it describes: its kind, its reference
  // and its download reference must be the ones of the package's own part.
  if (descriptor.part.kind !== part.kind) return "这份描述说的是另一类内容。";
  if (descriptor.part.artifact_ref.id !== part.artifact_ref.id
    || descriptor.part.artifact_ref.version !== part.artifact_ref.version
    || descriptor.part.artifact_ref.sha256 !== part.artifact_ref.sha256) {
    return "这份描述指向的是另一个产物。";
  }
  if (descriptor.part.download_ref !== part.download_ref) return "这份描述的下载引用与内容包不一致。";
  if (!/^[0-9a-f]{64}$/.test(descriptor.package_digest)) return "描述里没有内容包摘要。";
  if (expectedPackageDigest === null) {
    return "无法核对这份内容包的摘要：当前上下文没有它的产物引用，拒绝预览。";
  }
  if (descriptor.package_digest !== expectedPackageDigest) {
    return "这份描述的内容包摘要与当前内容包不符。";
  }
  if (!/^[0-9a-f]{64}$/.test(descriptor.receipt_digest)) return "描述里没有准备回执摘要。";
  if (!/^[0-9a-f]{64}$/.test(descriptor.sha256)) return "描述里没有产物摘要。";
  if (!Number.isSafeInteger(descriptor.bytes) || descriptor.bytes <= 0) return "描述里没有产物长度。";
  if (!CONTROLLED_REF.test(descriptor.object_id)) return "描述里没有受控产物编号。";
  const facts = descriptor.media_facts;
  // The part and its media facts must be of the same kind: a preview part that carries
  // audio facts is a different product.
  if (facts.kind !== PART_MEDIA_KIND[part.kind]) {
    return "这一部分的媒体事实与它在内容包里的种类不一致。";
  }
  if (!ALLOWED_CONTENT_TYPE[facts.kind].test(descriptor.content_type)) {
    return `描述里的产物类型（${descriptor.content_type}）不是这一类内容允许的类型。`;
  }
  if (descriptor.content_type.toLowerCase().includes("html")) {
    return "这一部分是 HTML 或脚本，已拒绝展示。";
  }
  // The timeline the product belongs to is the project's own clock: a product on a
  // different time base is not a product of this project.
  if (descriptor.timeline.fps.num !== clockFps.num || descriptor.timeline.fps.den !== clockFps.den) {
    return `这份描述的时间基帧率（${descriptor.timeline.fps.num}/${descriptor.timeline.fps.den}）与工作台时钟（${clockFps.num}/${clockFps.den}）不一致，已拒绝预览。`;
  }
  if (facts.kind === "video") {
    if (facts.fps.num !== descriptor.timeline.fps.num || facts.fps.den !== descriptor.timeline.fps.den) {
      return "产物的实际帧率与它自己的时间基不一致。";
    }
    if (facts.fps.num !== clockFps.num || facts.fps.den !== clockFps.den) {
      return `产物的实际帧率（${facts.fps.num}/${facts.fps.den}）与工作台时钟（${clockFps.num}/${clockFps.den}）不一致，已拒绝预览。`;
    }
    if (!Number.isSafeInteger(facts.frame_count) || facts.frame_count <= 0) return "描述里没有完整解码帧数。";
    if (facts.frame_count !== descriptor.timeline.frame_count) {
      return "产物的实际解码帧数与它自己的时间基长度不一致。";
    }
    return null;
  }
  if (facts.kind === "audio") {
    if (!Number.isSafeInteger(facts.sample_rate) || facts.sample_rate <= 0) return "描述里没有实际采样率。";
    if (!Number.isSafeInteger(facts.sample_count) || facts.sample_count <= 0) return "描述里没有实际样本数。";
    if (!Number.isSafeInteger(facts.channels) || facts.channels <= 0) return "描述里没有声道数。";
    // The audio must last as long as the timeline it belongs to: a narration that is
    // a different length than its own slot is a different product. The tolerance is
    // one *frame* of the project's clock, which is den/num seconds — not 1/num.
    const seconds = facts.sample_count / facts.sample_rate;
    const timelineSeconds = descriptor.timeline.frame_count * clockFps.den / clockFps.num;
    const frameSeconds = clockFps.den / clockFps.num;
    if (Math.abs(seconds - timelineSeconds) > frameSeconds) {
      return "音频的实际时长与它所在的时间基长度不一致。";
    }
    return null;
  }
  return null;
}

/**
 * The Host's canonical digest of the package document.
 *
 * The Host publishes a review package as an artifact whose content digest is the
 * canonical digest of the package document, and the artifact's own `Ref.sha256` is that
 * same digest. So the descriptor's `package_digest` is compared with the artifact
 * reference the current context carries for that package: the Host's own canonical
 * semantics, not a comparison this app invented.
 *
 * When the context does not carry that reference the app cannot verify the digest, and
 * it returns `null` — the caller then fails closed instead of claiming a binding it
 * does not have.
 */
function packageDigestOf(context: Context | null, packageId: string): string | null {
  if (context === null) return null;
  const reference = context.artifacts.find((artifact) => artifact.id === packageId);
  return reference === undefined ? null : reference.sha256;
}

/**
 * The states in which a run reviews nothing any more.
 *
 * A cancelled or failed run keeps the gate it accepted — the Host does not take it
 * back — but its review is over: the panel does not open a package of it again, and a
 * receipt that arrives late does not reopen one. A completed run has decided
 * everything it had to decide.
 */
const CLOSED_RUN_STATES: ReadonlySet<string> = new Set(["cancelled", "failed", "completed"]);

/**
 * The authority of the review that may be on screen.
 *
 * There is exactly one, and it is derived from exactly one source: the facts the
 * panel read last. The run's own state and its gates say what is being asked of the
 * operator right now, and nothing else does:
 *
 * - `pending`: the run is alive and a pending gate names the package under review.
 *   This is the ordinary review.
 * - `accepted`: the run is alive, there is no pending gate any more, and the gate of
 *   the package the panel read last has been accepted under a decision id. This is
 *   the receipt of a decision — and it belongs to this panel only when this panel is
 *   the one that made that decision.
 * - `closed`: the run is over, there are no facts, or the gate was settled by
 *   somebody else. Nothing of this domain may be shown, and nothing that is on its
 *   way may reopen it.
 */
type ReviewAuthority =
  | { readonly kind: "pending"; readonly run_id: string; readonly package_id: string }
  | {
      readonly kind: "accepted";
      readonly run_id: string;
      readonly package_id: string;
      readonly package_version: number;
      readonly decision_id: string;
    }
  | { readonly kind: "closed"; readonly reason: "no_facts" | "terminal_run" | "settled_elsewhere" };

/**
 * The authority of the review, derived from the facts and from the package the panel
 * read last.
 *
 * A run that is over closes the domain whatever its gates say. The Host keeps the
 * gates of a cancelled run in its history — and the panel is not that history: a
 * cancelled run reviews nothing, so the panel closes before the pending gate branch
 * is even reached.
 */
function reviewAuthorityOf(
  run: WorkflowRun | null | undefined,
  last: ReviewPackage | null,
  gateNeutralCoverPackageId: string | null = null,
  ownDecision: ReviewDecision | null = null,
): ReviewAuthority {
  if (run === null || run === undefined) return { kind: "closed", reason: "no_facts" };
  if (CLOSED_RUN_STATES.has(run.state)) return { kind: "closed", reason: "terminal_run" };
  for (const gate of run.gates) {
    if (gate.state !== "pending" || gate.review_package_id === null) continue;
    // A run that is over reviews nothing: the Host keeps the gates of a cancelled run
    // in its history, and the panel is not that history.
    return { kind: "pending", run_id: run.run_id, package_id: gate.review_package_id };
  }
  // A personal cover package is reviewable from its own immutable package record;
  // it deliberately has no RunGate. The receipt names the only package the panel may
  // open, and the package's persisted review state plus this panel's own decision
  // receipt determine whether it is pending or settled. This reuses ReviewPackage and
  // review.decide; it does not create a parallel review state machine or gate.
  if (run.scope.template_id === "personal-short-film" && gateNeutralCoverPackageId !== null) {
    if (last === null || last.package_id !== gateNeutralCoverPackageId || last.run_id !== run.run_id
      || last.kind !== "cover") {
      return { kind: "pending", run_id: run.run_id, package_id: gateNeutralCoverPackageId };
    }
    if (last.state === "pending") {
      return { kind: "pending", run_id: run.run_id, package_id: gateNeutralCoverPackageId };
    }
    if (last.state === "accepted" && ownDecision !== null
      && ownDecision.run_id === run.run_id
      && ownDecision.package_id === last.package_id
      && ownDecision.package_version === last.version) {
      return {
        kind: "accepted",
        run_id: run.run_id,
        package_id: last.package_id,
        package_version: last.version,
        decision_id: ownDecision.decision_id,
      };
    }
    return { kind: "closed", reason: "settled_elsewhere" };
  }
  // There is no pending gate. Only the gate of the package the panel read last may
  // still say something, and only when it names the decision that settled it.
  if (last !== null) {
    for (const gate of run.gates) {
      if (gate.review_package_id !== last.package_id) continue;
      if (gate.state !== "accepted" || gate.decision_id === null) continue;
      return {
        kind: "accepted",
        run_id: run.run_id,
        package_id: last.package_id,
        package_version: last.version,
        decision_id: gate.decision_id,
      };
    }
  }
  return { kind: "closed", reason: "settled_elsewhere" };
}

/**
 * Whether the panel holds the confirmation of the decision that settled the gate.
 *
 * The confirmation has to be the panel's own: the very decision id the gate carries,
 * about the very package and the very version, and made in the lifecycle that is on
 * screen. A gate that somebody else settled proves nothing about this panel, and a
 * confirmation of an earlier visit to the same package is not a confirmation of this
 * one.
 */
function holdsOwnConfirmation(
  authority: ReviewAuthority,
  decision: ReviewDecision | null,
  decisionEpoch: number,
  epoch: number,
): boolean {
  if (authority.kind !== "accepted") return false;
  if (decision === null) return false;
  if (decision.decision_id !== authority.decision_id) return false;
  if (decision.run_id !== authority.run_id) return false;
  if (decision.package_id !== authority.package_id) return false;
  if (decision.package_version !== authority.package_version) return false;
  // The confirmation belongs to the lifecycle that is on screen.
  return decisionEpoch === epoch;
}


const PHASE_LABELS: Record<string, string> = {  proposal_only: "仅有已录制提案",
  bindings_required: "需要素材绑定",
  materializing: "正在素材化",
  preview_ready: "预览已就绪",
  approval_required: "等待确认",
  ready_for_adoption: "可以采用",
  adopted: "已采用",
  stale: "基线已变化",
  failed: "失败",
  cancelled: "已取消",
  attention: "需要工程处理",
};

/** The shape of the recorded comparison the panel draws. */
interface RecordedComparison {
  readonly comparison_id: string;
  readonly project_id: string;
  readonly proposals: ReadonlyArray<{
    readonly proposal_id: string;
    readonly title: string;
    readonly summary: string;
    readonly segments: ReadonlyArray<{
      readonly segment_id: string; readonly role: string; readonly duration_frames: number;
    }>;
  }>;
}

/** The Studio's selection, in the shape the panel needs. */
interface StudioSelectionEvent {
  projectId?: string;
  time?: number;
  refs?: Array<{ kind: string; id?: string | null; start?: number; end?: number }>;
  range?: { start: number; end: number } | null;
}

/**
 * The stage router (Wave 3 `01` §5, `04` §5).
 *
 * The M5 URL is `#/idea` and `#/refine/:target_project_id`. The hash lives on the
 * Studio's own page, so the *panel* routes inside it: the native editor stays behind
 * either stage, and the panel is the Narralens side of the page.
 *
 * The idea stage is a draft and an opening action. It never creates a blank project —
 * that is M6/M7's work — and it never pretends the draft is a project.
 */
export type M5Stage = "idea" | "refine" | "delivery-preview";

export function stageFromHash(hash: string): { stage: M5Stage; target: string } {
  const value = hash.replace(/^#\/?/u, "");
  if (value.startsWith("refine/")) return { stage: "refine", target: value.slice("refine/".length) };
  if (value.startsWith("delivery-preview/")) {
    return { stage: "delivery-preview", target: value.slice("delivery-preview/".length) };
  }
  return { stage: "idea", target: "" };
}

/** Read the stage from the hash, and follow it when it changes. */
export function useStage(): { stage: M5Stage; target: string } {
  const read = (): { stage: M5Stage; target: string } => {
    const controlled=(window as {narralensNativeTransport?:{projectId?:string}}).narralensNativeTransport;
    if(controlled?.projectId)return {stage:'refine',target:controlled.projectId};
    return stageFromHash(window.location.hash);
  };
  const [value, setValue] = useState(read);
  useEffect(() => {
    const onHash = (): void => setValue(read());
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);
  return value;
}

/**
 * NL-013 D-06 · the chapter locator and the feedback panel, bound to ONE project and
 * ONE run.
 *
 * The subtree is keyed by (project, run). When either changes the whole subtree is
 * replaced, so the previous project's directory and the previous run's opinions are
 * gone before a new one can be read: nothing of the last object is ever on screen
 * under the next object's name.
 *
 * Two things are bound here and nowhere else:
 *
 * - **The version.** The panel reads the current committed snapshot again before it
 *   writes, so an opinion is always written against the revision that is on screen.
 * - **The selection.** The picked shot or scene carries the half-open sub-range the
 *   operator is looking at, so the opinion lands on the frames that were looked at and
 *   not on the whole timeline.
 *
 * Nothing here approves anything. Bringing an opinion into the editing flow fills the
 * existing change draft and nothing else: the project itself still changes only behind
 * the existing approval gate.
 */
function M5FeedbackLoop(props: {
  readonly client: AgentWorkbenchClient;
  readonly projectId: string;
  readonly runId: string;
  readonly frameScope: ChapterLocatorFrameScope;
  readonly onBringIntoEditing: (feedback: FeedbackFact) => void;
}) {
  const { client, projectId, runId, frameScope, onBringIntoEditing } = props;
  const [target, setTarget] = useState<FeedbackAnchorTarget | null>(null);
  return (
    <div className="m5-feedback-loop" data-nl-feedback-loop={runId}>
      <ChapterLocator
        client={client}
        runId={runId}
        selected={target}
        onSelect={setTarget}
        frameScope={frameScope}
      />
      <FeedbackAnchorPanel
        client={client}
        runId={runId}
        projectId={projectId}
        target={target}
        onTargetChange={setTarget}
        onBringIntoEditing={onBringIntoEditing}
      />
    </div>
  );
}

export function M5Panel({ client, targetProjectId, ui: uiProp }: M5PanelProps): React.JSX.Element {
  const api = useMemo(() => client ?? new GatewayApiClient(), [client]);
  const stage = useStage();
  const target = useMemo(() => {
    if (targetProjectId !== undefined && targetProjectId !== "") return targetProjectId;
    if (stage.stage === "refine" && stage.target !== "") return stage.target;
    const fromBridge = (window as { narralensTarget?: string }).narralensTarget;
    if (fromBridge !== undefined && fromBridge !== "") return fromBridge;
    return new URLSearchParams(window.location.search).get("target") ?? "";
  }, [stage.stage, stage.target, targetProjectId]);

  const [projection, setProjection] = useState<NativeWorkbenchProjection>();
  const [blocked, setBlocked] = useState<string>("");
  const [projectionLoading, setProjectionLoading] = useState(false);
  const [replay, setReplay] = useState<ComparisonReplayResponseV1>();
  const [materialization, setMaterialization] = useState<{
    materialization_id?: string; state?: string; [key: string]: unknown;
  }>({});
  const [impact, setImpact] = useState<ImpactSpecV1>();
  const [inventory, setInventory] = useState<ReadonlyArray<{
    asset_id: string; duration_frames: number; source_label: string; eligible: boolean;
  }>>([]);
  const [busy, setBusy] = useState("");
  /**
   * The action that owns the busy state.
   *
   * The busy state is one string, so the answer of one action may never clear the work
   * of another one. The owner is a token that only the action that took the busy state
   * can release it with.
   */
  const busyToken = useRef("");
  /** The token of the review decision that is on its way. */
  const reviewBusyToken = useRef("");
  /** The counter the busy tokens are made of. */
  const busySeq = useRef(0);
  /** Takes the busy state and returns the token that may release it. */
  const takeBusy = useCallback((key: string): string => {
    const token = `busy-${++busySeq.current}`;
    busyToken.current = token;
    setBusy(key);
    return token;
  }, []);
  /** Releases the busy state, but only for the action that took it. */
  const releaseBusy = useCallback((token: string): void => {
    if (busyToken.current !== token) return;
    busyToken.current = "";
    setBusy("");
  }, []);
  const [stickyKey, setStickyKey] = useState(() => `m5-${crypto.randomUUID()}`);

  const selectionStore = useMemo(() => new SelectionStore(), []);
  const uiStore = useMemo(() => new WorkbenchStore(), []);
  /**
   * The one clock.
   *
   * It is the panel's *and* the preview's clock: there is no second one. Its frame rate
   * is the project's own frame rate — the projection's — so a prepared product is
   * compared with the clock it will really be played on, and never with a guess.
   */
  const [clock, setClock] = useState(() => new PlaybackClock({ num: 30, den: 1 }));
  const coordinator = useMemo(() => new SelectionCoordinator(selectionStore), [selectionStore]);

  const [selection, setSelection] = useState<SelectionContext | null>(null);
  const [ui, setUi] = useState(uiStore.value);
  const [frame, setFrame] = useState(0);
  /** What the native Studio last reported, in its own words. */
  const [studioSelection, setStudioSelection] = useState<{ clipId: string; seconds: number } | null>(null);
  /** Which proxy holds the audio focus. Exactly one does. */
  const [focusedProxy, setFocusedProxy] = useState(0);
  /** The restore intent the undo or the redo produced. It is an intent, not a change. */
  const [restoreIntent, setRestoreIntent] = useState<{ target_snapshot_id: string } | null>(null);
  /** The last key the panel handled. It is published so the page's state can be read. */
  const [lastKey, setLastKey] = useState("");
  // ── the workbench observation surfaces ──────────────────────────────────────────────
  /** The real workflow, when the Host produced one. */
  const [workflow, setWorkflow] = useState<Workflow | null>(null);
  const [context, setContext] = useState<Context | null>(null);
  const [health, setHealth] = useState<HealthRead | null>(null);
  const [review, setReview] = useState<ReviewPackage | null>(null);
  const [reviewDecision, setReviewDecision] = useState<ReviewDecision | null>(null);
  /**
   * The project's own facts at the moment the decision was recorded.
   *
   * They are the baseline the adoption is read against: the commit is proven by the
   * project's own revision moving, not by the decision and not by a job.
   */
  const [decisionBaseline, setDecisionBaseline] = useState<AdoptionFacts | null>(null);
  /** Whether the package on screen is no longer the one the Host would answer about. */
  const [reviewStale, setReviewStale] = useState(false);
  /**
   * The cover candidates of the cover package on screen.
   *
   * `null` means the listing is not (yet) available: it is being read, or it could not
   * be read. The cover accept needs one of these candidates, so an unavailable listing
   * leaves the accept disabled and the other actions alone.
   */
  const [coverCandidates, setCoverCandidates] = useState<CoverCandidateDescriptorV1 | null>(null);
  /**
   * The digest of the cover candidate the operator picked.
   *
   * It is the digest of that candidate's own bytes, and it is the digest the decision
   * carries: a cover accept names the cover it accepts.
   */
  const [coverSelection, setCoverSelection] = useState<string | null>(null);
  /**
   * The answer of the cover package request.
   *
   * `null` means the request was not made yet. It is the receipt of the request and
   * nothing more: the package the Host published and the candidates it names. A refused
   * request keeps the refusal and its wire code, and never a made-up package.
   */
  const [coverRequest, setCoverRequest] = useState<CoverRequestReceipt | null>(null);
  const [coverSupplement, setCoverSupplement] = useState<CoverSupplementReceiptV1 | null>(null);
  /** Why the observation surfaces show what they show. It is never empty. */
  const [observation, setObservation] = useState("");
  /**
   * Whether the last observation really succeeded.
   *
   * It is `unknown` until a read has actually answered, and it goes back to `unknown`
   * when a read fails: a panel that has lost the connection does not keep claiming it
   * is connected.
   */
  const [connection, setConnection] = useState<"connected" | "disconnected" | "unknown">("unknown");
  /** When the facts were last really observed, in ISO-8601. */
  const [observedAt, setObservedAt] = useState<string | null>(null);
  const [systemOpen, setSystemOpen] = useState(false);
  const [selectionNotice,setSelectionNotice]=useState('');
  const [healthReadNotice,setHealthReadNotice]=useState('');
  /**
   * The revision of the local change draft.
   *
   * It is bumped when an opinion is brought into the editing flow: the draft panel
   * reads its own draft when it mounts, so the new opinion is read back by the same
   * draft the creator already had — not by a second draft somewhere else.
   */
  const [clipDraftRevision,setClipDraftRevision]=useState(0);
  /** What the feedback surfaces said about the handoff into the editing flow. */
  const [feedbackNotice,setFeedbackNotice]=useState('');
  const observationRefresh=useRef<(()=>Promise<void>)|null>(null);
  const refreshObservedFacts=async()=>{const read=observationRefresh.current;
    if(!read){setHealthReadNotice('工作台观察授权尚未就绪，请从项目入口重新进入。');return;}
    if(observationBusy.current){setHealthReadNotice('正在读取状态，不重复发起请求。');return;}
    setHealthReadNotice('正在读取Host最新采样…');await read();
    if(observationRefresh.current===read)setHealthReadNotice('读取已结束，状态按Host采样与连接提示显示；不重启服务或重新执行任务。');
  };
  /** The one prepared-preview slot. There is never a second one. */
  const [preview, setPreview] = useState<PreparedPreview | null>(null);
  const preparedPreviewFigure = useRef<HTMLElement>(null);
  useEffect(() => {
    if (preview !== null) preparedPreviewFigure.current?.scrollIntoView?.({ block: "center" });
  }, [preview]);
  /** Whether the prepared media is playing right now. */
  const [previewPlaying, setPreviewPlaying] = useState(false);
  /** The reason a preview was refused, in the operator's words. */
  const [previewReason, setPreviewReason] = useState("");
  /** The clock the health panel judges staleness against. */
  const [nowMs, setNowMs] = useState(() => Date.now());
  /** The controlled local-asset candidates and the registered inventory. */
  const [candidates, setCandidates] = useState<readonly LocalAssetCandidate[]>([]);
  const [localInventory, setLocalInventory] = useState<readonly LocalAssetInventoryItem[]>([]);
  const [localAssetError, setLocalAssetError] = useState<string | null>(null);
  const [localAssetNotice, setLocalAssetNotice] = useState<string | null>(null);
  const previewSlot = useRef<HTMLVideoElement | null>(null);
  /** Whether the panel is in review mode: the native editor is not driven. */
  const reviewMode = useRef(false);
  /** The last clip the native editor reported, so a real change can be seen. */
  const lastNativeClip = useRef<string | null>(null);
  /** The last report of the native editor, in its own values. */
  const lastNativeReport = useRef<{ clipId: string | null; seconds: number | null } | null>(null);
  /** The native position the panel has really observed. There is no guess. */
  const nativeObservation = useRef<{ clipId: string | null; seconds: number } | null>(null);
  /** The position the panel asked the editor to stop at, while it confirms it. */
  const pendingNativeSeek = useRef<number | null>(null);
  /**
   * The generation of the prepared preview that is being opened.
   *
   * An answer that belongs to an older generation is dropped: a slow read must never
   * reopen a preview that has been left in the meantime.
   */
  const previewGeneration = useRef(0);
  /** The read that is in flight, so it can be aborted when the preview is left. */
  const previewAbort = useRef<AbortController | null>(null);
  /** The object URL of the preview, so it can be revoked without touching the state. */
  const previewUrl = useRef<string | null>(null);
  /** The timer that advances the one clock while the prepared media plays. */
  const previewTicker = useRef<number | null>(null);
  /** The generation of the review read that is in flight. */
  const reviewGeneration = useRef(0);
  /** The review read that is in flight, so it can be aborted. */
  const reviewAbort = useRef<AbortController | null>(null);
  /** Which package the recorded decision belongs to. */
  const reviewIdentity = useRef("");
  /**
   * The exact domain of the package that is on screen.
   *
   * The project, the run, the package and its version. A receipt may only be applied
   * while this is still the domain on screen.
   */
  const reviewOwner = useRef("");
  /**
   * The domain the panel is committed to, from the facts that were read last.
   *
   * It is the run of those facts, the package their pending gate names and the state
   * that run is in. It changes as soon as the facts name another run or another
   * package, which is before that package has been read.
   */
  const reviewScope = useRef({ project_id: "", run_id: "", package_id: "", gate_id: "", run_state: "" });
  /**
   * The lifecycle of the panel. It only moves forward.
   *
   * A decision, a receipt and a read belong to the lifecycle they were made in. When
   * the operator leaves the package and comes back, the identity is the same but the
   * lifecycle is not: the earlier action must not land on the later one. The counter
   * is what tells the two apart — the name cannot, because the name is the same.
   */
  const reviewEpoch = useRef(0);
  /**
   * The decision the panel holds, mirrored for the checks that run without a render.
   */
  const reviewDecisionRef = useRef<ReviewDecision | null>(null);
  /**
   * The package the panel read last, even when it is not on screen any more.
   *
   * The authority of a settled gate is the gate of *this* package: it is the one the
   * facts may still say something about after the panel has closed. It is not cleared
   * by a close — a closed panel still has to know which package it closed — and it is
   * cleared when the panel leaves the domain altogether.
   */
  const reviewLastPackage = useRef<ReviewPackage | null>(null);
  /**
   * The lifecycle the held decision was made in.
   *
   * The receipt of a decision belongs to the lifecycle it was made in: a confirmation
   * of an earlier visit to the same package is not a confirmation of this one.
   */
  const reviewDecisionEpoch = useRef(-1);
  /**
   * The authority of the review that may be on screen: one state, one source.
   *
   * It is written by the facts and read by everything that may put something on the
   * panel — the read of a package, the answer of a decision, the failure of one. None
   * of them decides on its own whether it belongs here.
   */
  const reviewAuthority = useRef<ReviewAuthority>({ kind: "closed", reason: "no_facts" });
  /**
   * The package that is on screen.
   *
   * The package that is on screen is not the package the panel read last: the panel
   * closes without forgetting what it read, and it opens again only when the facts
   * say so.
   */
  const showReview = useCallback((document_: ReviewPackage | null): void => {
    setReview(document_);
  }, []);
  /**
   * The decision the panel holds.
   *
   * It is mirrored for the same reason: whether a gate was settled by *this* decision
   * is asked without a render. The lifecycle it was made in is kept with it.
   */
  const holdDecision = useCallback((decision: ReviewDecision | null, epoch = -1): void => {
    reviewDecisionRef.current = decision;
    reviewDecisionEpoch.current = decision === null ? -1 : epoch;
    setReviewDecision(decision);
  }, []);
  /** The generation of the cover candidate read that is in flight. */
  const coverGeneration = useRef(0);
  /** The cover candidate read that is in flight, so it can be aborted. */
  const coverAbort = useRef<AbortController | null>(null);
  /** Which package the cover candidates on screen belong to. */
  const coverIdentity = useRef("");
  /**
   * Close the review that is on screen.
   *
   * Everything that belongs to the closed domain goes with it: the read that is on its
   * way may not land any more, the receipt of a decision that was made in it is gone,
   * and the candidates and the pick of its package are dropped with it. The lifecycle
   * counter is not touched here — it only moves forward, and it moves when the domain
   * changes, not when the domain closes.
   *
   * The busy state is not touched either: a decision that is on its way still holds
   * it, and its own end releases it.
   */
  const closeReviewDomain = useCallback((): void => {
    // The read that is on its way is history from now on.
    reviewGeneration.current += 1;
    reviewAbort.current?.abort();
    reviewAbort.current = null;
    // The review and the receipt of the closed domain are gone.
    showReview(null);
    holdDecision(null);
    reviewIdentity.current = "";
    // The candidates and the pick of the closed package go with it.
    coverGeneration.current += 1;
    coverAbort.current?.abort();
    coverAbort.current = null;
    setCoverCandidates(null);
    setCoverSelection(null);
    coverIdentity.current = "";
  }, [holdDecision, showReview]);
  /** The number of the observation read that was issued last. */
  const observationSeq = useRef(0);
  /** Whether an observation read is still in flight. */
  const observationBusy = useRef(false);
  const [nativeTransportState,setNativeTransportState]=useState<string>(()=>(window as unknown as {narralensObservationStatus?:{state:string}}).narralensObservationStatus?.state??'unknown');
  useEffect(()=>{const apply=(state:unknown)=>setNativeTransportState(state==='settled'||state==='pending'||state==='failed'?state:'unknown');const observe=(event:Event)=>apply((event as CustomEvent<{state?:unknown}>).detail?.state);window.addEventListener('narralens:observation-transport',observe);apply((window as unknown as {narralensObservationStatus?:{state:string}}).narralensObservationStatus?.state);return()=>window.removeEventListener('narralens:observation-transport',observe);},[]);
  const [theme, setTheme] = useState<"system" | "dark" | "light">(() => {
    const saved = window.localStorage.getItem("narralens.m5.theme");
    return saved === "dark" || saved === "light" ? saved : "system";
  });
  const proxyRefs = useRef<(HTMLVideoElement | null)[]>([]);
  /**
   * The clip the panel has asked the native editor to select.
   *
   * The Studio reports its selection a few times a second, and until it has processed the
   * command its report still names the *old* clip. Overwriting the panel's selection with
   * that report would make the panel's own click a no-op. So the panel waits for the
   * editor to confirm — and gives up after two seconds, because a clip the editor does not
   * have must not freeze the panel.
   */
  const pendingClip = useRef<{ clipId: string; until: number } | null>(null);
  useEffect(()=>()=>{pendingClip.current=null;},[target,projection?.active_snapshot_id]);

  useEffect(() => selectionStore.subscribe((value) => setSelection(value)), [selectionStore]);
  useEffect(() => uiStore.subscribe((value) => setUi(value)), [uiStore]);
  useEffect(() => clock.onFrame((value) => setFrame(value)), [clock]);
  // The clock takes the project's own frame rate as soon as the projection says it,
  // and it keeps the frame it was on: the playhead never jumps because the rate
  // arrived.
  useEffect(() => {
    if (projection === undefined) return;
    if (clock.fps.num === projection.fps.num && clock.fps.den === projection.fps.den) return;
    const next = new PlaybackClock(projection.fps);
    next.seek(clock.frame);
    setClock(next);
  }, [clock, projection]);
  useEffect(() => {
    window.localStorage.setItem("narralens.m5.theme", theme);
    if (theme === "system") delete document.documentElement.dataset.theme;
    else document.documentElement.dataset.theme = theme;
  }, [theme]);

  const fail = useCallback((reason: unknown): void => {
    const error = reason instanceof GatewayApiError ? reason : undefined;
    uiStore.patch({
      error: {
        code: error?.code ?? "UNKNOWN",
        message: error?.message ?? "本地服务不可用，草稿仍保留",
        next: nextStepFor(error?.code ?? "UNKNOWN"),
      },
      phase: error?.code === "PROJECT_ATTENTION_REQUIRED" ? "attention" : "failed",
    });
  }, [uiStore]);

  /** Load the workbench: the read model the whole panel draws from. */
  const load = useCallback(async (): Promise<void> => {
    if (target === "") { setBlocked("页面没有指定 target 项目。"); return; }
    setProjectionLoading(true);
    try {
      const value = await api.workbench(target);
      setProjection(value);
      setBlocked("");
      uiStore.patch({ error: null });
      // A revision change relocates the selection or asks the operator to choose again.
      if (!coordinator.relocate(value)) {
        uiStore.patch({ phase: "stale", error: {
          code: "SELECTION_STALE",
          message: "选区所在的镜头已不存在，请重新选择。",
          next: "在上方镜头列表中重新选择一个镜头。",
        } });
      }
    } catch (reason) {
      const error = reason instanceof GatewayApiError ? reason : undefined;
      setBlocked(error?.message ?? "无法读取工作台投影。");
    } finally {
      setProjectionLoading(false);
    }
  }, [api, coordinator, target, uiStore]);

  useEffect(() => { void load(); }, [load]);

  /**
   * The observation client.
   *
   * It speaks the closed UI RPC over the Gateway with the independent UI proof. When
   * this tab has no UI credential — a native-only entry — the calls fail, and the
   * surfaces say that instead of showing something plausible.
   */
  const uiClient = useMemo<AgentWorkbenchClient | undefined>(() => {
    if (uiProp !== undefined) return uiProp;
    if (target === "") return undefined;
    return new AgentWorkbenchClient(
      { call: (surface, operation, input, signal) => api.uiCall(surface, operation, input, signal) },
      target,
    );
  }, [api, target, uiProp]);

  /**
   * The run the chapter surfaces are bound to.
   *
   * It is the run the Host currently reports as this project's active run, and only
   * when that run belongs to this project. With no run there is no chapter directory
   * to read and no opinions to show, so the surfaces are not mounted at all — they
   * never show the previous run's directory under a new name.
   *
   * The surfaces are bound to the project of the OBSERVER as well: while the panel is
   * looking at another project than the one the context was read for, nothing is
   * mounted at all. That is what makes the switch atomic — the previous project's
   * opinions are gone before the next project's can be read, and no answer of the
   * previous run can arrive under the next run's name.
   */
  const feedbackRunId = useMemo<string | null>(() => {
    if (context === null || uiClient === undefined) return null;
    if (context.project_id !== uiClient.projectId) return null;
    if (context.project_id !== projection?.project_id) return null;
    const run = context.active_run;
    if (run === null || run.project_id !== context.project_id) return null;
    return run.run_id;
  }, [context, projection?.project_id, uiClient]);

  /**
   * Where the creator is looking right now.
   *
   * The selection is the workbench's own half-open range and the preview frame is the
   * workbench's own playhead. The chapter surfaces narrow an anchor with them; they
   * never invent a range of their own.
   */
  const feedbackFrameScope = useMemo<ChapterLocatorFrameScope>(() => ({
    selection: selection === null
      ? null
      : { start_frame: selection.range.start_frame, end_frame_exclusive: selection.range.end_frame_exclusive },
    preview_frame: preview === null ? null : frame,
  }), [selection, preview, frame]);

  /**
   * Bring one opinion into the EXISTING change draft.
   *
   * The draft is the panel's own local draft — the same one the operator types in —
   * and only its `intent` is filled. Nothing is executed, nothing is adopted, and no
   * gate is touched: the project still changes only behind the existing approval.
   */
  const bringFeedbackIntoEditing = useCallback((feedback: FeedbackFact): void => {
    const clipId = selection?.clip_id;
    if (clipId === undefined) {
      setFeedbackNotice("先在镜头列表或原生时间轴选中一个镜头，再把意见带入修改流程。");
      return;
    }
    const draftKey = `narralens.m5.clip-draft:${projection?.project_id ?? ""}:${clipId}`;
    try {
      const raw = localStorage.getItem(draftKey);
      const saved = raw === null ? null : (JSON.parse(raw) as { intent?: unknown; keep?: unknown });
      const existing = typeof saved?.intent === "string" ? saved.intent.trim() : "";
      const keep = typeof saved?.keep === "string" ? saved.keep : "";
      const intent = existing === "" ? feedback.body : `${existing}\n${feedback.body}`;
      localStorage.setItem(draftKey, JSON.stringify({
        intent,
        keep,
        snapshot: projection?.active_snapshot_id ?? "",
      }));
    } catch {
      setFeedbackNotice("浏览器未允许写入本地草稿；意见仍留在反馈面板里，没有丢。");
      return;
    }
    setClipDraftRevision((value) => value + 1);
    setFeedbackNotice(
      `意见 ${feedback.feedback_id} 已带入当前镜头的修改要求。草稿只是修改要求：工程本身的改动仍要走既有审批闸门，意见不会被自动标记为已处理。`,
    );
  }, [projection?.project_id, projection?.active_snapshot_id, selection]);

  /**
   * The cancellation port.
   *
   * It is one port for the life of the panel, so the workbench's own polling never
   * changes what the control is talking to. It speaks the same closed UI RPC as the
   * observation client and the same independent UI proof — no second credential, no
   * second transport.
   */
  const jobCancelPort = useMemo(() => createJobCancelPort(
    { call: (surface, operation, input, signal) => api.uiCall(surface, operation, input, signal) },
  ), [api]);

  // ── the one prepared-preview slot ────────────────────────────────────────────────────

  /**
   * Stop the clock that follows the prepared media.
   *
   * The media and the clock are one: when the media stops, the clock stops with it, and
   * the frame it was on is kept.
   */
  const stopPreviewClock = useCallback((): void => {
    if (previewTicker.current !== null) {
      window.clearInterval(previewTicker.current);
      previewTicker.current = null;
    }
    setPreviewPlaying(false);
  }, []);

  /**
   * Leave the preview.
   *
   * The read in flight is aborted, the media stops, the object URL is revoked, and the
   * clock is left where it was. Nothing here is done through a state update in an
   * unmount cleanup: the URL is released directly, so leaving the page releases it too.
   */
  const closePreview = useCallback((reason?: string): void => {
    reviewMode.current = false;
    pendingNativeSeek.current = null;
    previewAbort.current?.abort();
    previewAbort.current = null;
    previewGeneration.current += 1;
    stopPreviewClock();
    const element = previewSlot.current;
    if (element !== null && typeof element.pause === "function") element.pause();
    const url = previewUrl.current;
    previewUrl.current = null;
    if (url !== null) URL.revokeObjectURL(url);
    setPreview(null);
    if (reason !== undefined) setPreviewReason(reason);
  }, [stopPreviewClock]);

  /**
   * Stop the native editor where the panel has really observed it.
   *
   * The upstream Studio has no pause command: it has a seek, and a seek pauses. So the
   * panel uses that one — it does not invent a pause, and it does not send the editor
   * to a position the panel has not observed.
   *
   * The command is a *capability*: when this page has no native command entry at all,
   * the editor cannot be stopped, and the panel must not take the clock over. The
   * answer says whether the editor was really asked to stop.
   */
  const pauseNativeAt = useCallback((seconds: number): boolean => {
    const studio = (window as { narralensStudio?: { command?: (command: unknown) => void } }).narralensStudio;
    if (studio === undefined || typeof studio.command !== "function") return false;
    pendingNativeSeek.current = seconds;
    studio.command({ type: "seek", time: seconds });
    return true;
  }, []);

  /**
   * Play the prepared media.
   *
   * The element really plays — this is where the narration is heard — and the one
   * clock follows it. Nothing is ever started on its own: the media starts because the
   * operator asked for it.
   */
  const playPreview = useCallback((): void => {
    const element = previewSlot.current;
    if (element === null || preview === null) return;
    // The element starts on the clock's position, not on its own.
    const seconds = clock.seconds;
    if (Number.isFinite(seconds)) element.currentTime = seconds;
    setPreviewPlaying(true);
    const started = element.play();
    if (started !== undefined && typeof started.catch === "function") {
      started.catch(() => {
        stopPreviewClock();
        setPreviewReason("预览无法播放：浏览器拒绝了这次播放请求。");
      });
    }
  }, [clock, preview, stopPreviewClock]);

  /** Pause the prepared media. The clock stops on the frame it was on. */
  const pausePreview = useCallback((): void => {
    stopPreviewClock();
    const element = previewSlot.current;
    if (element !== null && typeof element.pause === "function") element.pause();
  }, [stopPreviewClock]);

  // The observation facts. They are read again and again over the *real* read
  // transport, on a bounded timer, and every answer is stamped with the time it was
  // observed. A read that fails does not blank the surfaces and does not pretend the
  // connection holds: it becomes `unknown`, and the next successful read restores it.
  const observationGeneration = useRef(0);
  /** Which review package was asked for last, so it is not asked for again and again. */
  const reviewRequestKey = useRef("");
  useEffect(() => {
    const generation = ++observationGeneration.current;
    // A new scope starts empty: the facts of another project or another run are not
    // carried over.
    setWorkflow(null);
    setContext(null);
    setHealth(null);
    showReview(null);
    holdDecision(null);
    setReviewStale(false);
    reviewRequestKey.current = "";
    reviewIdentity.current = "";
    // The scope has changed: the facts of another project or another run are not
    // carried over, and a receipt of the old scope may not land on the new one.
    // Leaving a project ends the lifecycle: an action that was on its way in the old
    // one belongs to a life that has ended.
    reviewEpoch.current += 1;
    reviewScope.current = { project_id: "", run_id: "", package_id: "", gate_id: "", run_state: "" };
    reviewOwner.current = "";
    // The package of the old scope is not the package of the new one: the authority
    // of a settled gate is the gate of that package, and it belongs to the old scope.
    reviewLastPackage.current = null;
    reviewAuthority.current = { kind: "closed", reason: "no_facts" };
    setObservedAt(null);
    setConnection("unknown");
    if (uiClient === undefined) {
      setObservation("工作台观察入口未就绪：本次打开的工程没有独立的工作台界面授权。");
      return;
    }
    let cancelled = false;
    const controller = new AbortController();
    const read = async (): Promise<void> => {
      // The reads are serialized: a poll never starts while the previous one is still
      // on its way, so an older poll cannot land after a newer one.
      if (observationBusy.current) return;
      observationBusy.current = true;
      const seq = ++observationSeq.current;
      try {
        const [workflowValue, contextValue, healthValue] = await Promise.all([
          uiClient.readWorkflow(controller.signal),
          uiClient.readContext(controller.signal),
          uiClient.readHealth(controller.signal),
        ]);
        if (cancelled || generation !== observationGeneration.current) return;
        // Only the read that was issued last may write the facts.
        if (seq !== observationSeq.current) return;
        setWorkflow(workflowValue);
        setContext(contextValue);
        setHealth(healthValue);
        setObservedAt(new Date().toISOString());
        setConnection("connected");
        setObservation("");
      } catch (reason) {
        if (cancelled || generation !== observationGeneration.current) return;
        if (seq !== observationSeq.current) return;
        // The last known facts stay on screen, but they are no longer current: the
        // connection is unknown and the reason is said. A package that cannot be
        // confirmed cannot be decided, and a prepared preview is stopped.
        setConnection("unknown");
        setObservation(unavailableReason(reason));
        setReviewStale(true);
        closePreview("观察已断开：准备预览已停止。");
      } finally {
        observationBusy.current = false;
      }
    };
    observationRefresh.current=read;
    void read();
    const timer = setInterval(() => { void read(); }, 1_500);
    return () => {
      cancelled = true;
      controller.abort();
      // Leaving the panel ends the lifecycle: nothing that was on its way in it may
      // land on the next one.
      reviewEpoch.current += 1;
      if(observationRefresh.current===read)observationRefresh.current=null;
      clearInterval(timer);
    };
  }, [closePreview, uiClient]);

  /**
   * The cover candidates of the cover package on screen.
   *
   * The read is fenced the same way the review read is: it belongs to a generation, it
   * is aborted when a newer one starts, and the answer must still name the package it
   * was asked about. A late answer of an older package can therefore never land on a
   * newer one, and a package switch drops the listing and the picked candidate.
   */
  const readCoverCandidates = useCallback(async (document_: ReviewPackage): Promise<void> => {
    if (uiClient === undefined) return;
    const generation = ++coverGeneration.current;
    coverAbort.current?.abort();
    const controller = new AbortController();
    coverAbort.current = controller;
    // The listing is read again: what is on screen belongs to this package only.
    setCoverCandidates(null);
    try {
      const descriptor = await uiClient.readCoverCandidates({
        run_id: document_.run_id,
        package_id: document_.package_id,
        package_version: document_.version,
      }, controller.signal);
      if (generation !== coverGeneration.current) return;
      // The answer has to be about THIS package.
      if (descriptor.run_id !== document_.run_id
        || descriptor.package_id !== document_.package_id
        || descriptor.package_version !== document_.version) return;
      setCoverCandidates(descriptor);
    } catch {
      if (generation !== coverGeneration.current) return;
      // No listing, no accept: the operator may still refuse the cover.
      setCoverCandidates(null);
    }
  }, [uiClient]);

  /**
   * WHETHER THE COVER PACKAGE MAY BE ASKED FOR AT ALL.
   *
   * The gate is decided from the facts the Host itself published: the run is the
   * personal short film profile, it is still executable, and its own sample and
   * adoption gates are accepted. The Host re-checks every one of those facts — and the
   * ones the panel cannot see at all, like the trusted adoption of the sample — before
   * it writes anything, so this gate only keeps an offer that is certain to be refused
   * off the screen. It never promises that the request will succeed.
   */
  const coverRequestAllowed = useMemo<boolean>(() => {
    if (uiClient === undefined || context === null) return false;
    if (connection !== "connected") return false;
    const run = context.active_run;
    if (run === null || run === undefined) return false;
    if (run.scope.template_id !== "personal-short-film") return false;
    if (CLOSED_RUN_STATES.has(run.state)) return false;
    // Keep the existing gate-led review surface authoritative when any chapter or
    // delivery review is pending. The gate-neutral cover is opened after that review.
    if (run.gates.some((gate) => gate.state === "pending" && gate.review_package_id !== null)) return false;
    const sample = run.gates.find((gate) => gate.kind === "sample");
    const adoption = run.gates.find((gate) => gate.kind === "adoption");
    return sample?.state === "accepted" && adoption?.state === "accepted";
  }, [connection, context, uiClient]);

  const coverSupplementAllowed = useMemo<boolean>(() => {
    const run = context?.active_run;
    return uiClient !== undefined && connection === "connected" && run !== null && run !== undefined
      && run.scope.template_id === "personal-short-film" && !CLOSED_RUN_STATES.has(run.state)
      && review?.kind === "cover" && coverRequest?.status === "done"
      && reviewDecision?.choice === "accept" && reviewDecision.run_id === run.run_id
      && reviewDecision.package_id === review.package_id && reviewDecision.package_version === review.version
      && coverCandidates?.package_id === review.package_id;
  }, [connection, context, coverCandidates, coverRequest, review, reviewDecision, uiClient]);

  /**
   * ASK THE HOST FOR THE COVER PACKAGE OF THE CURRENT RUN.
   *
   * The request carries the run and nothing else: no path, no candidate, no digest, no
   * binding and no idempotency key. Everything else — the project, the principal, the
   * owner session, the sample, the adoption, the committed source and the generation —
   * is the Host's own fact, read by the Host itself.
   *
   * The receipt is shown as a receipt: the package that was published, the generation
   * the Host derived and the candidates that package names. A refusal keeps the wire
   * code and says nothing was published, because a refusal writes nothing.
   */
  const requestCoverPackage = useCallback(async (): Promise<void> => {
    if (uiClient === undefined || context === null) return;
    const run = context.active_run;
    if (run === null || run === undefined) return;
    const token = takeBusy("cover-request");
    setCoverRequest(null);
    try {
      const receipt = await uiClient.requestCoverPackage(run.run_id);
      // The candidates of the package that was just published. A listing that cannot be
      // read does not undo the publication: the receipt stays, and the candidates are
      // reported as unread.
      let covers: ReadonlyArray<CoverCandidateDescriptorV1Entry> = [];
      try {
        const descriptor = await uiClient.readCoverCandidates({
          run_id: receipt.run_id,
          package_id: receipt.package_id,
          package_version: receipt.package_version,
        });
        covers = descriptor.covers;
      } catch {
        covers = [];
      }
      setCoverRequest({
        status: "done",
        message: `已发布封面候选包 ${receipt.package_id}（第 ${receipt.generation} 代）。封面评审独立于运行状态：闸门与交付都不因它改变。`,
        package_id: receipt.package_id,
        generation: receipt.generation,
        candidate_set_id: receipt.candidate_set_id,
        covers,
      });
      // The request receipt is the Host-authored anchor for this gate-neutral review.
      // It names exactly one package and adds no RunGate. The ordinary observation
      // effect below opens that package through the existing review.read surface.
    } catch (reason) {
      const error = reason instanceof GatewayApiError ? reason : undefined;
      const code = error?.code ?? "COVER_REQUEST_FAILED";
      setCoverRequest({
        status: "refused",
        message: `封面候选包没有被发布（${code}）：${error?.message ?? "本地服务没有给出可读的理由"}。运行状态与闸门没有改变。`,
        covers: [],
      });
    } finally {
      releaseBusy(token);
    }
  }, [context, releaseBusy, takeBusy, uiClient]);

  /** Publishing is an explicit action after the accepted cover review. */
  const publishCoverSupplement = useCallback(async (): Promise<void> => {
    if (uiClient === undefined || context?.active_run == null || review === null || review.kind !== "cover"
      || reviewDecision?.choice !== "accept" || reviewDecision.run_id !== context.active_run.run_id
      || reviewDecision.package_id !== review.package_id || reviewDecision.package_version !== review.version) return;
    const token = takeBusy("cover-publish");
    setCoverSupplement(null);
    try {
      const receipt = await uiClient.publishCoverSupplement(context.active_run.run_id);
      setCoverSupplement(receipt);
      await observationRefresh.current?.();
    } catch (reason) {
      fail(reason);
    } finally {
      releaseBusy(token);
    }
  }, [context, fail, releaseBusy, review, reviewDecision, takeBusy, uiClient]);

  /**
   * The review package is named by a real gate. It is never guessed.
   *
   * The read is fenced: it belongs to a generation, it is aborted when a newer one
   * starts, it belongs to the lifecycle it was issued in, and the answer must still
   * name the project, the run and the package that were asked for.
   *
   * What may land on the panel is decided by ONE thing: the authority. An ordinary
   * read — the read of the package a pending gate names — may land while that gate is
   * still the authority. The read that follows the panel's own decision may keep the
   * settled package on screen, and only while it is proved by the very decision id
   * the gate carries, by the operation that issued it and by the version it is about.
   */
  const readReviewPackage = useCallback(async (
    runId: string,
    packageId: string,
    operationToken = "",
  ): Promise<void> => {
    if (uiClient === undefined) { showReview(null); setReviewStale(false); return; }
    const generation = ++reviewGeneration.current;
    const readEpoch = reviewEpoch.current;
    reviewAbort.current?.abort();
    const controller = new AbortController();
    reviewAbort.current = controller;
    try {
      const document_ = await uiClient.readReview(runId, packageId, controller.signal);
      // A newer read has spoken: this answer is history.
      if (generation !== reviewGeneration.current) return;
      if (document_.project_id !== uiClient.projectId) return;
      if (document_.run_id !== runId || document_.package_id !== packageId) return;
      // The lifecycle the read was issued in is not the one on screen: it is history.
      if (readEpoch !== reviewEpoch.current) return;
      // THE authority: what may land on the panel is not decided here.
      const authority = reviewAuthority.current;
      if (authority.kind === "closed") return;
      if (authority.run_id !== runId || authority.package_id !== packageId) return;
      if (authority.kind === "accepted") {
        // The gate of this package is settled. Only the read that follows the panel's
        // own decision may keep it on screen, and only while it is proved by the very
        // decision id the gate carries, by the operation that issued it, and by the
        // version it is about. An ordinary read of a settled package reopens
        // history: it may not.
        if (operationToken === "") return;
        if (reviewBusyToken.current !== operationToken) return;
        const decision = reviewDecisionRef.current;
        if (decision === null) return;
        if (decision.decision_id !== authority.decision_id) return;
        if (decision.run_id !== runId || decision.package_id !== packageId) return;
        if (decision.package_version !== document_.version) return;
      }
      const identity = `${document_.run_id}@${document_.package_id}@${document_.version}`;
      // A decision belongs to the package it was made about. A different package, a
      // different version or a different run does not inherit it.
      if (reviewIdentity.current !== "" && reviewIdentity.current !== identity) {
        holdDecision(null);
      }
      reviewIdentity.current = identity;
      // The exact domain of the package that is on screen. A receipt of another domain
      // may not land on it.
      const owner = `${document_.project_id}@${document_.run_id}@${document_.package_id}@${document_.version}`;
      if (reviewOwner.current !== "" && reviewOwner.current !== owner) {
        // The package that was on screen is gone. The decision that was on its way
        // belongs to it: its busy state is released here, and its receipt will not land
        // on the package that took the panel.
        if (reviewBusyToken.current !== "") {
          releaseBusy(reviewBusyToken.current);
          reviewBusyToken.current = "";
        }
      }
      reviewOwner.current = owner;
      // The package this read is about is the package the panel read last, whether it
      // is on screen or not: the authority of a settled gate is the gate of that
      // package.
      reviewLastPackage.current = document_;
      // A different package never inherits the listing or the picked candidate.
      if (coverIdentity.current !== identity) {
        coverIdentity.current = identity;
        setCoverSelection(null);
      }
      showReview(document_);
      setReviewStale(false);
      if (document_.kind === "cover") {
        void readCoverCandidates(document_);
      } else {
        // Not a cover package: there is no cover listing to keep.
        coverGeneration.current += 1;
        coverAbort.current?.abort();
        coverAbort.current = null;
        setCoverCandidates(null);
      }
    } catch {
      if (generation !== reviewGeneration.current) return;
      // The last known package stays on screen, but it is no longer current: it
      // cannot be decided until a read has really answered. The request key is
      // released, so the next observation reads the package again.
      reviewRequestKey.current = "";
      setReviewStale(true);
    }
  }, [holdDecision, readCoverCandidates, releaseBusy, showReview, uiClient]);

  useEffect(() => {
    if (uiClient === undefined || context === null) {
      // The facts name no domain: nothing of another domain may land on this panel.
      reviewScope.current = { project_id: "", run_id: "", package_id: "", gate_id: "", run_state: "" };
      reviewAuthority.current = { kind: "closed", reason: "no_facts" };
      closeReviewDomain();
      return;
    }
    const run = context.active_run;
    if (run === null || run === undefined) {
      reviewScope.current = { project_id: "", run_id: "", package_id: "", gate_id: "", run_state: "" };
      reviewAuthority.current = { kind: "closed", reason: "no_facts" };
      closeReviewDomain();
      return;
    }
    // The *current* pending gate names the package under review. A gate that was
    // already decided keeps its package, but it is history: it is not what the
    // operator is being asked about now.
    const gate = run.gates.find((candidate) => candidate.state === "pending"
      && candidate.review_package_id !== null);
    const neutralCoverPackageId = gate === undefined
      && run.scope.template_id === "personal-short-film"
      && coverRequest?.status === "done"
      && typeof coverRequest.package_id === "string"
      ? coverRequest.package_id
      : null;
    // The domain the panel is committed to: the run of the facts, the package their
    // pending gate names and the state that run is in. It is written BEFORE the package
    // is read, so a decision that is on its way is foreign from the moment the facts
    // name another package.
    const next = {
      project_id: uiClient.projectId,
      run_id: run.run_id,
      package_id: gate?.review_package_id ?? neutralCoverPackageId ?? "",
      gate_id: gate?.gate_id ?? (neutralCoverPackageId === null ? "" : "gate-neutral-cover"),
      run_state: run.state,
    };
    const previous = reviewScope.current;
    // Leaving a package for another one ends the lifecycle of the action that was made
    // in it. The identity is the same when the operator comes back, so what tells the
    // two lifecycles apart is the counter and not the name.
    const moved = previous.run_id !== "" && (
      previous.project_id !== next.project_id
      || previous.run_id !== next.run_id
      || (next.package_id !== "" && previous.package_id !== next.package_id)
    );
    // A run that is over ends the lifecycle too: nothing that was on its way in it may
    // land on the panel any more.
    const closedNow = CLOSED_RUN_STATES.has(next.run_state);
    const closedBefore = CLOSED_RUN_STATES.has(previous.run_state);
    if (moved || (closedNow && !closedBefore)) reviewEpoch.current += 1;
    reviewScope.current = next;
    // THE authority: one state, one source — the facts that were read last. It is
    // written before anything is put on the panel, so every read and every answer
    // asks the same question of the same facts.
    const authority = reviewAuthorityOf(run, reviewLastPackage.current, neutralCoverPackageId, reviewDecisionRef.current);
    reviewAuthority.current = authority;
    if (authority.kind === "closed") {
      // The domain is closed: a run that is over, no facts at all, or a gate that
      // somebody else settled. The review goes, whatever the gates of the history say,
      // and nothing that is on its way may reopen it.
      closeReviewDomain();
      return;
    }
    if (authority.kind === "accepted") {
      // The gate of the package the panel is on is settled. The receipt belongs to the
      // panel only when this panel is the one that made that decision, in the
      // lifecycle that is on screen. A gate somebody else settled, and a confirmation
      // of an earlier visit to the same package, close the panel.
      if (!holdsOwnConfirmation(authority, reviewDecisionRef.current,
        reviewDecisionEpoch.current, reviewEpoch.current)) {
        closeReviewDomain();
        return;
      }
      // The decision of this panel has ended its gate: the receipt stays on screen.
      return;
    }
    // A pending gate: the ordinary review. The package it names is read, and only
    // that read may take the panel.
    // The key carries the versions the Host publishes, so an *updated* package of the
    // same id is read again instead of being suppressed by the previous request.
    const key = [
      run.run_id,
      gate?.gate_id ?? (neutralCoverPackageId === null ? "" : "gate-neutral-cover"),
      authority.package_id,
      context.project_revision,
      context.workflow_revision,
      context.control_revision,
      context.selection_version,
    ].join("|");
    if (reviewRequestKey.current === key) return;
    reviewRequestKey.current = key;
    void readReviewPackage(run.run_id, authority.package_id);
  }, [closeReviewDomain, context, coverRequest, readReviewPackage, showReview, uiClient]);

  // The three proxies: all of them play, one of them has the audio, and one that leaves
  // the viewport is paused. The observer is the browser's own, so "off screen" means what
  // it means to the page.
  useEffect(() => {
    const observer = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        const element = entry.target as HTMLVideoElement;
        if (entry.isIntersecting) { void element.play().catch(() => undefined); }
        else element.pause();
      }
    }, { threshold: 0.01 });
    for (const element of proxyRefs.current) {
      if (element !== null && element !== undefined) observer.observe(element);
    }
    return () => observer.disconnect();
  }, [projection === undefined]);
  useEffect(() => {
    for (const [index, element] of proxyRefs.current.entries()) {
      if (element === null || element === undefined) continue;
      // Exactly one audio focus: while the prepared preview holds it, the proxies are
      // muted and stopped.
      const holdsFocus = preview === null && index === focusedProxy;
      element.muted = !holdsFocus;
      if (preview === null) void element.play().catch(() => undefined);
      else element.pause();
    }
  }, [focusedProxy, preview, projection === undefined]);
  useEffect(() => {
    if (target === "" || projection?.format!=="narralens.workbench@1.0") return;
    void api.inventory(target)
      .then((value) => { setInventory(value.assets); uiStore.patch({ error: null }); })
      .catch((reason) => { fail(reason); });
  }, [api, fail, target, uiStore, projection?.format]);

  // The materialization's own status. The page shows the real state and never a made-up
  // percentage, and the impact button only opens once the worker has really finished.
  useEffect(() => {
    const id = materialization.materialization_id;
    if (id === undefined || projection === undefined) return;
    let cancelled = false;
    const poll = async (): Promise<void> => {
      for (;;) {
        const status = await api.materialization(id, projection.project_id).catch(() => undefined);
        if (cancelled || status === undefined) return;
        setMaterialization((current) => ({ ...current, ...status }));
        const state = String(status.state ?? "");
        if (["ready_for_adoption", "failed", "cancelled", "attention"].includes(state)) return;
        await new Promise((done) => setTimeout(done, 1_000));
      }
    };
    void poll();
    return () => { cancelled = true; };
  }, [materialization.materialization_id, projection, api]);

  // The native Studio's selection, in frames. The conversion happens at the boundary.
  useEffect(() => {
    const onSelection = (event: Event): void => {
      const detail = (event as CustomEvent<StudioSelectionEvent>).detail;
      const clipId = detail.refs?.find((ref) => ref.kind === "clip")?.id ?? null;
      const seconds = typeof detail.time === "number" && Number.isFinite(detail.time)
        ? detail.time
        : null;
      // The panel's observation of the native timeline: the position it has really
      // seen. Without it there is nowhere to pause the editor, and 0 is not a guess
      // the panel is allowed to make.
      if (seconds !== null) nativeObservation.current = { clipId, seconds };
      if (!projection) return;
      // A report that names a *different* clip — or a *different* time inside the same
      // clip — means the native timeline really moved. A periodic report of the same
      // value is not a user action.
      const previous = lastNativeReport.current;
      const moved = previous !== null
        && (previous.clipId !== clipId
          || previous.seconds === null
          || seconds === null
          || Math.abs(previous.seconds - seconds) > NATIVE_EPSILON);
      if (reviewMode.current) {
        // In review mode the native report does not write the selection. A real move
        // stops the preview, and the clock is left where it was.
        const pending = pendingNativeSeek.current;
        if (pending !== null && seconds !== null && Math.abs(seconds - pending) <= NATIVE_EPSILON) {
          // The echo of the panel's own seek: the editor confirming where it stopped.
          pendingNativeSeek.current = null;
          lastNativeReport.current = { clipId, seconds };
          return;
        }
        lastNativeReport.current = { clipId, seconds };
        if (moved) closePreview("原生时间线已经移动：预览已停止，播放头留在原处。");
        return;
      }
      lastNativeReport.current = { clipId, seconds };
      // A preview that is still being read belongs to the position the editor was in.
      // When the editor really moves, that read is abandoned: it must not open a
      // preview of a place the operator has left.
      if (moved && previewAbort.current !== null) {
        closePreview("原生时间线已经移动：这一次预览读取已作废。");
      }
      lastNativeClip.current = clipId ?? null;
      const range = detail.range;
      const fps = projection.fps;
      const toFrame = (seconds: number | undefined): number =>
        projection.format==='narralens.created-workbench@1.0' ? (frameFromNativeSeconds(seconds,fps)??NaN) : seconds === undefined ? 0 : Math.max(0, Math.floor(seconds * fps.num / fps.den));
      const pending = pendingClip.current;
      if (pending !== null) {
        if (pending.clipId === clipId) pendingClip.current = null;
        else if (Date.now() < pending.until) {
          // The editor has not confirmed yet: its report still names the previous clip.
          setStudioSelection({ clipId: clipId ?? "", seconds: detail.time ?? 0 });
          return;
        } else pendingClip.current = null;
      }
      const previousClipId=coordinator.current?.clip_id;
      // A clip ref without a marked range means the full clip, not an empty range
      // at the playhead (which may be in another clip).
      const next = range == null
        ? coordinator.selectClip(projection,clipId??"")
        : coordinator.selectFromStudio(projection,{clipId:clipId??"",
          startFrame:toFrame(range.start),endFrameExclusive:toFrame(range.end)});
      setStudioSelection(seconds===null?null:{clipId:clipId??"",seconds});
      if(projection.format==='narralens.created-workbench@1.0'){
        // Cursor observation is valid even with no selected clip; that does not
        // authorize a modification or fabricate a selection. Review mode returns above.
        const observed=frameFromNativeSeconds(seconds,projection.fps);
        if(observed!==null)clock.seek(Math.min(Math.max(0,projection.frame_count-1),observed));
      }else if(next!==null&&next.clip_id!==previousClipId){clock.seek(next.range.start_frame);}
      if(next!==null)setSelectionNotice('');
    };
    window.addEventListener("narralens:studio-selection", onSelection);
    return () => window.removeEventListener("narralens:studio-selection", onSelection);
  }, [clock, coordinator, projection]);

  // The keyboard: the panel's own shortcuts, and the ones the Studio leaves alone.
  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      setLastKey(`${event.key}:${event.shiftKey ? "shift" : "plain"}`);
      const target_ = event.target as HTMLElement | null;
      if (target_ && ["INPUT", "TEXTAREA", "SELECT"].includes(target_.tagName)) return;
      if (event.key === "/") {
        event.preventDefault();
        document.getElementById("narralens-atlas-search")?.focus();
        return;
      }
      if (event.key === "Escape") {
        const open = document.querySelector<HTMLElement>("[data-narralens-dialog='open']");
        if (open !== null) {
          const focusId = open.dataset.focusReturn;
          open.removeAttribute("data-narralens-dialog");
          open.hidden = true;
          if (focusId !== undefined) document.getElementById(focusId)?.focus();
        }
        return;
      }
      if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
        if (!projection) return;
        if(projection.format==='narralens.created-workbench@1.0'&&!reviewMode.current)return;
        event.preventDefault();
        // The clock is the authority for the playhead; the selection follows it out of
        // the clip it was in. One frame per press, one second (thirty frames) with Shift.
        const step = event.shiftKey ? projection.fps.num : 1;
        const last = Math.max(0, projection.frame_count - 1);
        const next = Math.max(0, Math.min(last, clock.frame + (event.key === "ArrowLeft" ? -step : step)));
        clock.seek(next);
        setFrame(next);
        const clip = projection.clips.find((candidate) =>
          next >= candidate.start_frame && next < candidate.end_frame_exclusive);
        if (!reviewMode.current && clip !== undefined && clip.clip_id !== coordinator.current?.clip_id) {
          coordinator.selectClip(projection, clip.clip_id, {
            start_frame: next, end_frame_exclusive: next + 1,
          });
        }
        return;
      }
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "z") {
        // The browser's undo is for the *draft*; a committed change goes through the
        // history intent, impact and confirmation.
        event.preventDefault();
        return;
      }
      if (event.key.toLowerCase() === "f" && !event.ctrlKey && !event.metaKey && !event.altKey) {
        // Pinned OpenFilm names timeline fit as Shift+Z. M5's approved shortcut is F,
        // so the bridge translates it without creating a second timeline command.
        event.preventDefault();
        window.dispatchEvent(new KeyboardEvent("keydown", {
          key: "Z", code: "KeyZ", shiftKey: true, bubbles: true, cancelable: true,
        }));
      }
    };
    // The capture phase, on purpose: the Studio binds the arrow keys for its own
    // playhead and stops their propagation, so a bubble-phase listener on `window`
    // would never hear them.
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [clock, coordinator, projection]);

  const selectClip = useCallback((clipId: string): void => {
    if (!projection) return;
    // Choosing a clip in review mode leaves the preview and goes back to editing: the
    // selection is really applied, not silently dropped.
    if (reviewMode.current) closePreview("已退出预览：回到原生时间线继续编辑。");
    // A preview that is still being read belongs to the old selection: the operator
    // has moved on, and the read is abandoned.
    else if (previewAbort.current !== null) closePreview("选区已经改变：这一次预览读取已作废。");
    const next = coordinator.selectClip(projection, clipId);
    if (next === null) return;
    clock.seek(next.range.start_frame);
    setFrame(next.range.start_frame);
    // The native timeline follows: the Studio is told what to select, and the panel waits
    // for the editor to confirm before it believes the editor's next report.
    const request={clipId,until:Date.now()+3_000};pendingClip.current=request;
    setSelectionNotice('正在定位原生镜头…');
    window.setTimeout(()=>{if(pendingClip.current===request){pendingClip.current=null;setSelectionNotice('原生编辑区尚未确认此镜头，请重选或在原生时间轴选择。');}},3000);
    const studio = (window as { narralensStudio?: { command: (command: unknown) => void } }).narralensStudio;
    if (studio === undefined) {pendingClip.current=null;setSelectionNotice('原生命令入口尚未就绪，请稍后重选。');return;}
    // The editor may still be loading its timeline, so the panel asks again until the
    // editor confirms. Three asks, 600ms apart: an editor that never confirms is an
    // editor that does not have the clip, and the panel must not wait forever.
    let attempt = 0;
    const ask = (): void => {
      studio.command({ type: "select-clip", id: clipId, seek: true });
      attempt += 1;
      if (attempt >= 3) return;
      window.setTimeout(() => {
        if (pendingClip.current === request) ask();
      }, 600);
    };
    ask();
  }, [clock, coordinator, projection]);

  // ── the one prepared-preview slot ────────────────────────────────────────────────────

  /**
   * Open one prepared part.
   *
   * The order is the contract's: the descriptor first, then the identity and the
   * timeline checks, then the bytes, and only then the object URL. A refusal at any
   * step leaves the slot empty and says why.
   *
   * The whole read belongs to one generation: an answer that arrives after the preview
   * was left, switched or replaced is dropped, and it never reopens the slot.
   */
  const openPreparedPart = useCallback(async (part: ReviewPart): Promise<void> => {
    if (uiClient === undefined) { setPreviewReason("工作台观察入口未就绪，无法读取准备内容。"); return; }
    if (review === null) { setPreviewReason("当前没有待审阅的包。"); return; }
    // The editor is stopped where the panel has really observed it. Without an
    // observation there is nowhere to stop it, and the panel does not guess 0.
    if (nativeObservation.current === null) {
      setPreviewReason("尚未观测到原生时间线的位置：无法在正确位置暂停编辑区，这里不会猜测 0。");
      return;
    }
    const generation = ++previewGeneration.current;
    previewAbort.current?.abort();
    const controller = new AbortController();
    previewAbort.current = controller;
    setPreviewReason("");
    let descriptor: PreviewMediaDescriptorV1;
    try {
      descriptor = await uiClient.describePart({
        run_id: review.run_id,
        package_id: review.package_id,
        package_version: review.version,
        part_kind: part.kind,
        artifact_ref: part.artifact_ref,
      }, controller.signal);
    } catch (reason) {
      if (generation !== previewGeneration.current) return;
      setPreviewReason(`无法取得该部分的真实描述：${unavailableReason(reason)}`);
      return;
    }
    if (generation !== previewGeneration.current) return;
    const refusal = refusePreview(
      descriptor, review, part, clock.fps, packageDigestOf(context, review.package_id),
    );
    if (refusal !== null) { setPreviewReason(refusal); return; }
    if (descriptor.bytes > MAX_INLINE_REVIEW_BYTES) {
      setPreviewReason("视频较长，请从验收指引打开本地候选文件或对照片段。");
      return;
    }
    const ref = part.download_ref;
    if (ref === null || !CONTROLLED_REF.test(ref)) {
      setPreviewReason("该部分没有可读取的受控媒体引用。");
      return;
    }
    let media: { readonly bytes: Uint8Array; readonly etag: string; readonly contentType: string };
    try {
      media = await api.reviewMedia(ref, controller.signal);
    } catch (reason) {
      if (generation !== previewGeneration.current) return;
      setPreviewReason(`读取预览失败：${unavailableReason(reason)}`);
      return;
    }
    if (generation !== previewGeneration.current) return;
    const digest = await sha256Hex(media.bytes);
    if (generation !== previewGeneration.current) return;
    if (digest !== descriptor.sha256 || media.bytes.byteLength !== descriptor.bytes) {
      setPreviewReason("读取到的字节与描述不符，已拒绝预览。");
      return;
    }
    if (media.etag !== `"${descriptor.sha256}"`) {
      setPreviewReason("媒体标识与描述不符，已拒绝预览。");
      return;
    }
    if (media.contentType !== descriptor.content_type) {
      setPreviewReason("读取到的内容类型与描述不符，已拒绝预览。");
      return;
    }
    // Everything the contract asks for has been checked. Now the editor stops — at the
    // position the panel has *just* observed, not at the position it had when the read
    // began: a reader that moved the timeline while the bytes were loading must not be
    // rewound.
    const observed = nativeObservation.current;
    if (observed === null) {
      setPreviewReason("原生时间线的位置已经丢失：无法在正确位置暂停编辑区，拒绝预览。");
      return;
    }
    if (!pauseNativeAt(observed.seconds)) {
      setPreviewReason("这个页面没有原生命令入口：无法暂停编辑区，拒绝接管时钟。");
      return;
    }
    // The one clock goes to the frame the editor was stopped at: the editor and the
    // prepared media are at the same place, and the panel reads one position.
    clock.seek(clock.frameFor(observed.seconds));
    const previousUrl = previewUrl.current;
    previewUrl.current = null;
    if (previousUrl !== null) URL.revokeObjectURL(previousUrl);
    if (descriptor.media_facts.kind === "text" || descriptor.media_facts.kind === "json") {
      const text = new TextDecoder("utf-8").decode(media.bytes);
      setPreview({ part, descriptor, url: null, text, label: PART_LABEL[part.kind] });
    } else {
      const url = URL.createObjectURL(new Blob([new Uint8Array(media.bytes).buffer as ArrayBuffer], {
        type: descriptor.content_type,
      }));
      previewUrl.current = url;
      setPreview({ part, descriptor, url, text: null, label: PART_LABEL[part.kind] });
    }
    // The read is over: nothing is in flight any more.
    previewAbort.current = null;
    reviewMode.current = true;
  }, [api, clock.fps, context, pauseNativeAt, review, uiClient]);

  // The slot's media element follows the one clock. While the media plays, the clock
  // is the authority and the element is corrected only when it drifts; while it is
  // parked, the element is paused and shows the clock's position exactly.
  useEffect(() => {
    const element = previewSlot.current;
    if (element === null || preview === null) return;
    if (!previewPlaying && typeof element.pause === "function") element.pause();
    const seconds = clock.seconds;
    const tolerance = previewPlaying ? 0.25 : 0.05;
    if (Number.isFinite(seconds) && Math.abs(element.currentTime - seconds) > tolerance) {
      element.currentTime = seconds;
    }
  }, [clock, frame, preview, previewPlaying]);

  // While the prepared media plays, the one clock advances. The media is the sound and
  // the picture; the clock is the panel's single position, and it is what every other
  // surface reads.
  useEffect(() => {
    if (!previewPlaying || preview === null) return;
    const frameMs = clock.fps.den * 1000 / clock.fps.num;
    const lastFrame = Math.max(0, preview.descriptor.timeline.frame_count - 1);
    let last = Date.now();
    const timer = window.setInterval(() => {
      const now = Date.now();
      const elapsed = now - last;
      if (elapsed <= 0) return;
      const frames = Math.floor(elapsed / frameMs);
      if (frames <= 0) return;
      last += frames * frameMs;
      const next = clock.frame + frames;
      if (next >= lastFrame) {
        clock.seek(lastFrame);
        stopPreviewClock();
        return;
      }
      clock.seek(next);
    }, Math.max(10, Math.round(frameMs / 2)));
    return () => { window.clearInterval(timer); };
  }, [clock, preview, previewPlaying, stopPreviewClock]);

  // Leaving the page releases the object URL, stops the media and aborts the read that
  // is in flight. No state is set here: an unmount must not cause a re-render of a
  // component that is already gone.
  useEffect(() => () => {
    previewAbort.current?.abort();
    previewAbort.current = null;
    previewGeneration.current += 1;
    // The cover candidate read is released with the page: no answer of an abandoned
    // read can land on a panel that is already gone.
    coverAbort.current?.abort();
    coverAbort.current = null;
    coverGeneration.current += 1;
    if (previewTicker.current !== null) {
      window.clearInterval(previewTicker.current);
      previewTicker.current = null;
    }
    const element = previewSlot.current;
    if (element !== null && typeof element.pause === "function") element.pause();
    const url = previewUrl.current;
    previewUrl.current = null;
    if (url !== null) URL.revokeObjectURL(url);
  }, []);

  // A new scope invalidates a preview that is still being read: the read is aborted
  // and its answer can no longer open a slot.
  useEffect(() => () => {
    previewAbort.current?.abort();
    previewAbort.current = null;
    previewGeneration.current += 1;
  }, [target]);

  // The health sample is judged against the clock; the clock ticks so a stale sample
  // becomes unknown on its own.
  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  // ── the local assets and the review decision ───────────────────────────────────────

  /** The project the candidates and the inventory on screen belong to. */
  const localAssetsProject = useRef("");
  /** The cursor of the candidate listing: the next page, when there is one. */
  const [candidatesCursor, setCandidatesCursor] = useState<string | null>(null);
  /** The cursor of the inventory: the next page, when there is one. */
  const [inventoryCursor, setInventoryCursor] = useState<string | null>(null);
  /** How many pages of candidates are on screen. */
  const [candidatesPages, setCandidatesPages] = useState(0);
  /** How many pages of inventory are on screen. */
  const [inventoryPages, setInventoryPages] = useState(0);
  /** The generation of the candidate listing that is on screen. */
  const sourceGeneration = useRef(0);
  /** The generation of the inventory that is on screen. */
  const inventoryGeneration = useRef(0);
  /** The request key of the last declaration, shown so an unknown result reconciles. */
  const [localAssetRequestKey, setLocalAssetRequestKey] = useState<string | null>(null);

  /**
   * Read one page of the controlled candidates.
   *
   * The cursor is the Host's own, and it belongs to the generation that asked for it:
   * a page that arrives after the listing was restarted is dropped, and the pages that
   * were read are never kept as if they were the whole listing.
   */
  const readSourcePage = useCallback(async (cursor: string | null, append: boolean): Promise<void> => {
    if (uiClient === undefined) { setLocalAssetError("工作台观察入口未就绪，无法读取素材清单。"); return; }
    const generation = ++sourceGeneration.current;
    try {
      const listing = await uiClient.readLocalSourceFiles(cursor === null ? {} : { cursor });
      if (generation !== sourceGeneration.current) return;
      setCandidates((current) => append ? [...current, ...listing.candidates] : listing.candidates);
      setCandidatesCursor(listing.cursor_next);
      setCandidatesPages((pages) => append ? pages + 1 : 1);
      setLocalAssetError(null);
    } catch (reason) {
      if (generation !== sourceGeneration.current) return;
      if (isExpired(reason)) {
        // The cursor is stale: the listing starts again at the first page.
        setCandidates([]);
        setCandidatesCursor(null);
        setCandidatesPages(0);
        sourceGeneration.current += 1;
        await readSourcePage(null, false);
        setLocalAssetError("候选已过期：已经回到第一页重新读取。");
        return;
      }
      setLocalAssetError(localAssetFailure(reason));
    }
  }, [uiClient]);

  /** Read one page of the registered assets. It has its own cursor and its own pages. */
  const readInventoryPage = useCallback(async (cursor: string | null, append: boolean): Promise<void> => {
    if (uiClient === undefined) { setLocalAssetError("工作台观察入口未就绪，无法读取素材清单。"); return; }
    const generation = ++inventoryGeneration.current;
    try {
      const inventory = await uiClient.readLocalAssets(cursor === null ? {} : { cursor });
      if (generation !== inventoryGeneration.current) return;
      setLocalInventory((current) => append ? [...current, ...inventory.items] : inventory.items);
      setInventoryCursor(inventory.cursor_next);
      setInventoryPages((pages) => append ? pages + 1 : 1);
      setLocalAssetError(null);
    } catch (reason) {
      if (generation !== inventoryGeneration.current) return;
      if (isExpired(reason)) {
        // The cursor is stale: the inventory starts again at the first page.
        setLocalInventory([]);
        setInventoryCursor(null);
        setInventoryPages(0);
        inventoryGeneration.current += 1;
        await readInventoryPage(null, false);
        setLocalAssetError("清单已过期：已经回到第一页重新读取。");
        return;
      }
      setLocalAssetError(localAssetFailure(reason));
    }
  }, [uiClient]);

  /** Read the first page of both listings. */
  const loadLocalAssets = useCallback(async (): Promise<void> => {
    if (uiClient === undefined) { setLocalAssetError("工作台观察入口未就绪，无法读取素材清单。"); return; }
    // Another project starts empty: the candidates and the assets of another project
    // are never shown under this one, and neither are their cursors.
    if (localAssetsProject.current !== uiClient.projectId) {
      localAssetsProject.current = uiClient.projectId;
      setCandidates([]);
      setLocalInventory([]);
      setCandidatesCursor(null);
      setInventoryCursor(null);
      setCandidatesPages(0);
      setInventoryPages(0);
      sourceGeneration.current += 1;
      inventoryGeneration.current += 1;
    }
    await Promise.all([readSourcePage(null, false), readInventoryPage(null, false)]);
  }, [readInventoryPage, readSourcePage, uiClient]);

  useEffect(() => { void loadLocalAssets(); }, [loadLocalAssets]);

  /** Ask for the next page of candidates. */
  const loadMoreCandidates = useCallback((): void => {
    if (candidatesCursor === null) return;
    void readSourcePage(candidatesCursor, true);
  }, [candidatesCursor, readSourcePage]);

  /** Ask for the next page of the registered assets. */
  const loadMoreInventory = useCallback((): void => {
    if (inventoryCursor === null) return;
    void readInventoryPage(inventoryCursor, true);
  }, [inventoryCursor, readInventoryPage]);

  /**
   * Register one declared local asset.
   *
   * The request key is bound to the declaration by the client, so the same declaration
   * always carries the same key and an unknown outcome is reconciled with that key
   * rather than with a new one. What matters here is that an unknown outcome is
   * reported as unknown and the inventory is re-read, rather than the declaration
   * being declared successful.
   */
  const registerLocalAsset = useCallback(async (request: LocalAssetRegistrationRequest): Promise<void> => {
    if (uiClient === undefined) { setLocalAssetError("工作台观察入口未就绪，无法登记素材。"); return; }
    const token = takeBusy("local-asset");
    setLocalAssetError(null);
    setLocalAssetNotice(null);
    try {
      const item = await uiClient.importLocalAsset(request);
      setLocalAssetRequestKey(uiClient.registrationKeyFor(request) ?? null);
      setLocalAssetNotice(`声明已登记：清单里有了 ${item.asset_id}。登记只是清单里的一条，不等于已采用或已交付。`);
      await loadLocalAssets();
    } catch (reason) {
      setLocalAssetRequestKey(uiClient.registrationKeyFor(request) ?? null);
      setLocalAssetError(localAssetFailure(reason));
    } finally { releaseBusy(token); }
  }, [loadLocalAssets, releaseBusy, takeBusy, uiClient]);

  /**
   * Record one decision about the package under review.
   *
   * The same package and the same choice keep the same request key, so an unknown
   * result is reconciled with the same key instead of being re-sent under a new one.
   */
  const reloadSavedNative=useCallback(async()=>{
    if(!uiClient||!projection||!context)return;
    const token=takeBusy('native-reopen');closePreview('正在载入已保存版本。');
    try{
      const entry=validateNativeEntry(await uiClient.reopenNative());
      if(entry.project_id!==projection.project_id||entry.revision!==context.project_revision
        ||entry.snapshot_id!==context.snapshot_id||entry.expires_at<=Date.now())throw new Error('NATIVE_ENTRY_MOVED');
      window.location.assign(entry.url);
    }catch{setObservation('已保存版本入口暂不可用，请刷新观察后重试。');}
    finally{releaseBusy(token);}
  },[uiClient,projection,context,closePreview,takeBusy,releaseBusy]);

  const decisionKeys = useRef(new Map<string, string>());
  const decideReview = useCallback(async (
    choice: "accept" | "changes_requested" | "reject" | "accept_and_adopt",
  ): Promise<void> => {
    if (uiClient === undefined || review === null) return;
    // The project's facts *before* the decision: they are the baseline the adoption is
    // read against, and the baseline has to be the one the decision was made on.
    const baseline: AdoptionFacts | null = context === null ? null : {
      project_revision: context.project_revision,
      snapshot_id: context.snapshot_id,
      source_digest: context.source_digest,
    };
    // A cover accept NAMES the cover it accepts: it carries the digest of the bytes of
    // ONE candidate of the set the package named. Without a picked candidate there is
    // no decision to send at all: an accept that names no cover is not a decision.
    const coverAccept = review.kind === "cover"
      && (choice === "accept" || choice === "accept_and_adopt");
    const named = coverSelection !== null && coverCandidates !== null
      && coverCandidates.covers.some((entry) => entry.sha256 === coverSelection);
    if (coverAccept && !named) return;
    const slot = `${review.package_id}@${review.version}:${choice}`;
    const idempotency_key = decisionKeys.current.get(slot) ?? `m5-${crypto.randomUUID()}`;
    decisionKeys.current.set(slot, idempotency_key);
    // The exact domain this decision is made in: the project, the run, the package and
    // its version. It is the domain the receipt belongs to.
    const owner = `${review.project_id}@${review.run_id}@${review.package_id}@${review.version}`;
    // The lifecycle this decision is made in. The identity above is the same when the
    // operator leaves the package and comes back, so the identity cannot tell the two
    // apart; the counter can.
    const epoch = reviewEpoch.current;
    const token = takeBusy("review");
    reviewBusyToken.current = token;
    /**
     * Whether this decision still belongs to the domain on screen.
     *
     * It is judged from the facts that were read last, not from a guess: the run they
     * name, the package their pending gate names and the state that run is in. Another
     * run, or another pending package, is another domain. An empty pending gate is not
     * on its own another domain — a decision of this very panel empties it — but a run
     * that is over is: a cancelled or failed run reviews nothing any more, and nothing
     * may reopen it.
     *
     * The lifecycle and the workbench token belong to the action as well: an action
     * that has left the package, or that no longer holds the workbench, is not the
     * action that is on its way any more.
     */
    const stillOurs = (): boolean => {
      const scope = reviewScope.current;
      if (scope.project_id !== review.project_id) return false;
      // A run that is over does not review any more: nothing may reopen it.
      if (CLOSED_RUN_STATES.has(scope.run_state)) return false;
      // THE authority: what may land on the panel is not decided here, but it is
      // asked here. A closed domain takes nothing; a domain that names another
      // package takes nothing of this one.
      const authority = reviewAuthority.current;
      if (authority.kind === "closed") return false;
      if (authority.run_id !== review.run_id) return false;
      if (authority.package_id !== review.package_id) return false;
      // The package on screen is the very one the decision was made about.
      if (reviewOwner.current !== "" && reviewOwner.current !== owner) return false;
      // The lifecycle the decision was made in is still the one on screen.
      if (reviewEpoch.current !== epoch) return false;
      // The action that owns the decision is still the one that holds the workbench.
      if (reviewBusyToken.current !== token) return false;
      return true;
    };
    try {
      const decision = await uiClient.decideReview({
        meta: { idempotency_key, correlation_id: crypto.randomUUID() },
        package: review,
        choice,
        ...(coverAccept ? { plan_sha256: coverSelection } : {}),
      });
      // The answer belongs to the domain it was asked in. If the panel has moved on,
      // the decision the Host wrote is kept, but its receipt is not shown on another
      // domain and the package it was about is not read back.
      if (!stillOurs()) return;
      // The answer has to be the one the facts wait for. When the gate of this package
      // has already been settled, the authority names the decision that settled it,
      // and an answer of another decision is not the receipt of this package.
      const authority = reviewAuthority.current;
      if (authority.kind === "accepted" && authority.decision_id !== decision.decision_id) return;
      holdDecision(decision, epoch);
      setDecisionBaseline(baseline);
      // The facts are read again: the decision changed the package's own state, and the
      // panel must show what the Host says now, not what it said before. The read is
      // the observation's own read: the panel has one reader of the facts, so an older
      // answer can never push the newer facts out.
      try {
        await observationRefresh.current?.();
        if (!stillOurs()) return;
        // The old package is read back only while this action still owns the domain:
        // a read that runs after the panel has left would open a package that is
        // history. The read carries the token of this operation, because it is the
        // only read that may keep a settled package on screen.
        if (!stillOurs()) return;
        await readReviewPackage(review.run_id, review.package_id, token);
      } catch {
        // The periodic observation will read it again; nothing is claimed meanwhile.
      }
    } catch (reason) {
      // A definite expired-plan refusal wrote no decision. A new explicit click
      // needs a fresh command; unknown transport outcomes retain the replay key.
      if (reason instanceof GatewayApiError && reason.code === "IMPACT_STALE") decisionKeys.current.delete(slot);
      // A late failure belongs to the domain it happened in: it is not shown on a
      // panel that is showing another domain.
      if (stillOurs()) fail(reason);
    }
    finally {
      if (reviewBusyToken.current === token) reviewBusyToken.current = "";
      releaseBusy(token);
    }
  }, [context, coverCandidates, coverSelection, fail, holdDecision, readReviewPackage, review, takeBusy, releaseBusy, uiClient]);

  /**
   * What is known about the adoption.
   *
   * It is read from the project's own facts, not from the decision: the decision says
   * a person chose, the commit says the Host published a new version, and the native
   * acknowledgement says the editor loaded it.
   *
   * A revision that advanced is a commit that happened, not necessarily *this*
   * adoption: an unrelated native edit or another adoption moves it too. The adoption
   * is registered only when a commit is bound to this decision, and the panel has no
   * such binding today, so it stays pending until the Host supplies one.
   */
  const adoption = reviewDecision === null ? null : reviewAdoptionState({
    decision: reviewDecision,
    atDecision: decisionBaseline,
    current: context === null ? null : {
      project_revision: context.project_revision,
      snapshot_id: context.snapshot_id,
      source_digest: context.source_digest,
    },
  });

  // The recorded comparison the page replays. It is named by the operator, and it is
  // always an *existing* D4.1 recording: M5 never calls a provider.
  const [sourceComparisonId, setSourceComparisonId] = useState("");

  const runReplay = useCallback(async (): Promise<void> => {
    if (!projection) return;
    const token = takeBusy("replay");
    try {
      const response = await api.replay(projection.project_id, {
        format: "narralens.comparison-replay-request@1.0",
        source_comparison_id: sourceComparisonId,
        // The page states the target's own revision: the recording's baseline is checked by
        // the Host against the migration plan, so the operator does not have to know it.
        base_revision: projection.revision,
        idempotency_key: `${stickyKey}-replay`,
      });
      setReplay(response);
      uiStore.patch({ phase: "proposal_only", error: null });
    } catch (reason) { fail(reason); }
    finally { releaseBusy(token); }
  }, [api, fail, projection, releaseBusy, sourceComparisonId, stickyKey, takeBusy, uiStore]);

  const runMaterialize = useCallback(async (): Promise<void> => {
    if (!projection || !replay) return;
    const comparison = replay.comparison as RecordedComparison;
    const proposal = comparison.proposals[0];
    if (proposal === undefined) return;
    const token = takeBusy("materialize");
    try {
      const bindings = proposal.segments.map((segment, index) => {
        const asset = inventory[index % Math.max(1, inventory.length)];
        return {
          segment_id: segment.segment_id,
          asset_id: asset?.asset_id ?? "",
          source_start_frame: 0,
          source_end_frame_exclusive: segment.duration_frames,
        };
      });
      const created = await api.materialize(projection.project_id, {
        comparison_id: replay.comparison_id,
        proposal_id: proposal.proposal_id,
        base_revision: projection.revision,
        expected_source_digest: projection.source_digest,
        control_revision: projection.control_revision,
        segment_bindings: bindings,
        idempotency_key: `${stickyKey}-materialize`,
      });
      setMaterialization(created);
      uiStore.patch({ phase: "materializing", error: null });
    } catch (reason) { fail(reason); }
    finally { releaseBusy(token); }
  }, [api, fail, inventory, projection, releaseBusy, replay, stickyKey, takeBusy, uiStore]);

  const runImpact = useCallback(async (): Promise<void> => {
    if (!projection || !materialization.materialization_id) return;
    const token = takeBusy("impact");
    try {
      const spec = await api.impact(projection.project_id, {
        format: "narralens.impact-request@1.0",
        base_revision: projection.revision,
        expected_source_digest: projection.source_digest,
        control_revision: projection.control_revision,
        intent: { op: "adopt_materialization", materialization_id: materialization.materialization_id },
        idempotency_key: `${stickyKey}-impact`,
      });
      setImpact(spec);
      uiStore.patch({ phase: "approval_required", error: null });
    } catch (reason) { fail(reason); }
    finally { releaseBusy(token); }
  }, [api, fail, materialization.materialization_id, projection, releaseBusy, stickyKey, takeBusy, uiStore]);

  const runAdopt = useCallback(async (): Promise<void> => {
    if (!projection || !impact || !materialization.materialization_id) return;
    const token = takeBusy("adopt");
    try {
      await api.nativeWrite("timeline.adopt_materialization", projection.project_id, {
        format: "narralens.adopt-request@1.0",
        base_revision: projection.revision,
        expected_source_digest: projection.source_digest,
        control_revision: projection.control_revision,
        materialization_id: materialization.materialization_id,
        impact_id: impact.impact_id,
        impact_hash: impact.impact_hash,
        approval: { confirmed: true },
        idempotency_key: `${stickyKey}-adopt`,
      });
      // The page refreshes *before* it says so: "已采用" must mean the projection the
      // operator is looking at is the one the write produced.
      await load();
      uiStore.patch({ phase: "adopted", error: null });
    } catch (reason) { fail(reason); }
    finally { releaseBusy(token); }
  }, [api, fail, impact, load, materialization.materialization_id, projection, releaseBusy, stickyKey, takeBusy, uiStore]);

  const runIntent = useCallback(async (op: "undo" | "redo"): Promise<void> => {
    if (!projection) return;
    const token = takeBusy(op);
    try {
      const intent = op === "undo" ? await api.undo(projection.project_id) : await api.redo(projection.project_id);
      // An intent is not a change: the page says "准备撤回/重做", and the operator still
      // has to see the impact and confirm it.
      uiStore.patch({ phase: "approval_required", error: null });
      setImpact(undefined);
      setRestoreIntent({ target_snapshot_id: intent.target_snapshot_id });
    } catch (reason) { fail(reason); }
    finally { releaseBusy(token); }
  }, [api, fail, projection, releaseBusy, takeBusy, uiStore]);

  const runRestoreImpact = useCallback(async (): Promise<void> => {
    if (!projection || restoreIntent === null) return;
    const token = takeBusy("restore-impact");
    try {
      const spec = await api.impact(projection.project_id, {
        format: "narralens.impact-request@1.0",
        base_revision: projection.revision,
        expected_source_digest: projection.source_digest,
        control_revision: projection.control_revision,
        intent: { op: "restore_snapshot", target_snapshot_id: restoreIntent.target_snapshot_id },
        idempotency_key: `${stickyKey}-restore-impact`,
      });
      setImpact(spec);
      uiStore.patch({ phase: "approval_required", error: null });
    } catch (reason) { fail(reason); }
    finally { releaseBusy(token); }
  }, [api, fail, projection, releaseBusy, restoreIntent, stickyKey, takeBusy, uiStore]);

  const runRestore = useCallback(async (): Promise<void> => {
    if (!projection || restoreIntent === null || impact === undefined) return;
    const token = takeBusy("restore");
    try {
      await api.nativeWrite("history.restore", projection.project_id, {
        format: "narralens.restore-request@1.0",
        base_revision: projection.revision,
        expected_source_digest: projection.source_digest,
        control_revision: projection.control_revision,
        target_snapshot_id: restoreIntent.target_snapshot_id,
        impact_id: impact.impact_id,
        impact_hash: impact.impact_hash,
        approval: { confirmed: true },
        idempotency_key: `${stickyKey}-restore`,
      });
      await load();
      uiStore.patch({ phase: "adopted", error: null });
      setRestoreIntent(null);
      setImpact(undefined);
    } catch (reason) { fail(reason); }
    finally { releaseBusy(token); }
  }, [api, fail, impact, load, projection, releaseBusy, restoreIntent, stickyKey, takeBusy, uiStore]);

  const createLock = useCallback(async (): Promise<void> => {
    if (!projection) return;
    const token = takeBusy("lock");
    try {
      await api.createLock(projection.project_id, {
        format: "narralens.lock-request@1.0",
        base_control_revision: projection.control_revision,
        lock_type: "visual", scope: "project", target_id: null,
        start_frame: 0, end_frame_exclusive: projection.frame_count,
        reason_code: "preserve_visual",
        idempotency_key: `${stickyKey}-lock`,
      });
      await load();
    } catch (reason) { fail(reason); }
    finally { releaseBusy(token); }
  }, [api, fail, load, projection, releaseBusy, stickyKey, takeBusy, uiStore]);

  const releaseLock = useCallback(async (lockId: string): Promise<void> => {
    if (!projection) return;
    const token = takeBusy("lock");
    try {
      await api.releaseLock(projection.project_id, lockId, projection.control_revision,
        `${stickyKey}-release-${lockId}`);
      await load();
    } catch (reason) { fail(reason); }
    finally { releaseBusy(token); }
  }, [api, fail, load, projection, releaseBusy, stickyKey, takeBusy, uiStore]);

  const selectedClip = projection === undefined ? undefined : clipOf(projection, selection);
  const proposals = replay === undefined ? [] : (replay.comparison as RecordedComparison).proposals;
  const pageClips = projection === undefined ? [] : projection.clips.filter((clip) => clip.kind === "page");
  const chapters = pageClips.length < 20 ? [] : Array.from(
    { length: Math.ceil(pageClips.length / 20) }, (_, index) => ({
      id: `chapter-${index + 1}`, title: `第 ${index + 1} 章`, first: pageClips[index * 20],
    }));
  const atlasClips = pageClips.filter((clip) => {
    const query = ui.atlasQuery.trim().toLowerCase();
    if (query === "") return true;
    return clip.clip_id.toLowerCase().includes(query)
      || (clip.source_shot_id ?? "").toLowerCase().includes(query)
      || (clip.source_label ?? "").toLowerCase().includes(query);
  });

  if (blocked !== "") {
    return <div className="m5-panel" data-narralens-panel="blocked">
      <h2>Narralens</h2>
      <p role="alert" className="m5-error">{blocked}</p>
      <p className="m5-fineprint">可重新读取当前工程；不会启动生成、采用内容或修改工程。</p>
      <button type="button" disabled={projectionLoading || target === ""}
        onClick={() => { void load(); }}>重新读取工作台</button>
    </div>;
  }
  if (stage.stage === "idea") {
    return <div className="m5-panel" data-narralens-panel="idea" data-stage="idea">
      <header className="m5-head">
        <h2>想法草稿</h2>
        <p className="m5-facts"><span>本阶段不创建空白工程</span></p>
      </header>
      <section className="m5-section">
        <label htmlFor="narralens-idea-draft">草稿（仅保存在本机，不会被当作已建工程）</label>
        <textarea id="narralens-idea-draft" rows={6} value={ui.intent}
          placeholder="写下你的导演意图…"
          onChange={(event) => uiStore.patch({ intent: event.target.value })} />
        <p className="m5-fineprint">草稿不会伪装成已生成的工程；空白工程的创建属于 M6/M7。</p>
        <button type="button" className="m5-primary" disabled={target === ""}
          onClick={() => { window.location.hash = `#/refine/${encodeURIComponent(target)}`; }}>
          打开已迁移的 OpenFilm 工程
        </button>
        {target === "" ? <p className="m5-fineprint">这个页面没有指向任何已迁移工程。</p> : null}
      </section>
    </div>;
  }
  if (stage.stage === "delivery-preview") {
    return <div className="m5-panel" data-narralens-panel="delivery-preview" data-stage="delivery-preview">
      <header className="m5-head"><h2>交付预览</h2></header>
      <section className="m5-section">
        <p>交付导出尚未开放：M5 只做同页精修、受控采用与封面候选评审，不做渲染、标题或 preflight。</p>
        <p className="m5-fineprint">这一页不会提供假的导出按钮。</p>
      </section>
    </div>;
  }
  if (projection === undefined) {
    return <div className="m5-panel" data-narralens-panel="loading"><h2>Narralens</h2><p>正在读取工作台…</p></div>;
  }

  return <div className="m5-panel" data-narralens-panel="ready" data-stage="refine" data-phase={projection.format==='narralens.created-workbench@1.0'?(projection.frame_count>0?'saved':'not_started'):ui.phase}
    data-target={projection.project_id} data-revision={projection.revision}
    data-control-revision={projection.control_revision}
    data-selection-clip={selection?.clip_id ?? ""}
    data-selection-source-shot={selection?.source_shot_id ?? ""}
    data-selection-range={selection === null
      ? "" : `${selection.range.start_frame}-${selection.range.end_frame_exclusive}`}
    data-playhead={frame}
    data-locks={projection.active_locks.length}
    data-inventory={inventory.length}
    data-last-key={lastKey}
    data-history={projection.history.length}
    data-studio-selection={studioSelection === null ? "" : studioSelection.clipId}
    data-studio-seconds={studioSelection === null ? "" : String(studioSelection.seconds)}>
    {workflow === null ? null : (
      <WorkflowTopBar
        workflow={workflow}
        {...(context?.active_run?.workflow.template_id==='personal-short-film'?{stageLabels:{definition:'创作确认',sample:'完整粗剪',delivery:'质检与导出'}}:{})}
        connection={connection}
        {...(observedAt === null ? {} : { observedAt })}
      />
    )}
    {/* A run authorization is a WRITE. It is never offered from a cached run while the
        connection is not known to be live, and it is never the place a retry is found. */}
    {uiClient && connection === "connected" ? <PersonalRunControl client={uiClient} run={context?.active_run??null} nowMs={nowMs}
      jobs={context?.active_jobs??null}
      cancel={jobCancelPort}/> : null}
    {uiClient && projection.format === 'narralens.created-workbench@1.0' ?
      <WorkflowRoutePanel key={projection.project_id} client={uiClient} /> : null}
    {uiClient && workflow?.nodes.find(n=>n.node_id==='delivery')?.job_id ? <DeliveryCard client={uiClient} api={api} jobId={workflow.nodes.find(n=>n.node_id==='delivery')!.job_id!} /> : null}
    {observation === "" ? null : (
      <p className="nl-muted" data-nl-observation="unavailable" role="status">{observation}</p>
    )}

    <section className="m5-section" aria-labelledby="m5-system-title">
      <h3 id="m5-system-title">系统</h3>
      <button type="button" aria-expanded={systemOpen} onClick={() => setSystemOpen(!systemOpen)}>
        {systemOpen ? "收起系统面板" : "打开系统面板（可继续剪辑）"}
      </button>
      {/* The retry focus is only offered for a CURRENTLY OBSERVED run that the Host says
          may be retried. A cached run, an unknown connection, or a step whose previous
          renderer was never proven settled never produces a retry affordance. */}
      <SystemControlPanel
        health={health}
        nowMs={nowMs}
        open={systemOpen}
        onClose={() => setSystemOpen(false)}
        observationUnavailable={connection !== "connected"}
        run={context?.active_run ?? null}
        workflow={workflow}
        {...(connection === "connected" && context?.active_run?.next_actions.includes('retry_failed_step') ? {
          impact: '本轮制作有未完成步骤，可重新授权后由 Agent 接续。',
          onLocateRetry: () => document.querySelector<HTMLElement>('[data-nl-run-authorization="required"] button')?.focus(),
        } : {})}
        actions={{onCheckService:()=>void refreshObservedFacts(),onCheckDependencies:()=>void refreshObservedFacts()}}
      />
      {healthReadNotice?<p role="status">{healthReadNotice}</p>:null}
      {projection.format==='narralens.created-workbench@1.0'&&(nativeTransportState!=='settled'||connection!=='connected')?<p className="nl-native-sync" role="status">原生观察尚未完成同步，暂不确认当前版本与选区；长时间未恢复请从项目入口重开。</p>:<NativeSyncIndicator context={context} />}
      {uiClient&&context&&projection.format==='narralens.created-workbench@1.0'&&context.snapshot_id!==projection.active_snapshot_id&&
        <button type="button" data-nl-native-reopen="true" disabled={busy!==''} onClick={()=>void reloadSavedNative()}>载入已保存版本（r{context.project_revision}）</button>}

    </section>

    {projection.format === "narralens.created-workbench@1.0" ? (
      <section className="m5-section" aria-labelledby="m5-preview-title">
        <h3 id="m5-preview-title">准备预览</h3>
        <p className="nl-muted">候选内容用于审片，当前已保存内容以原生剪辑区为准；采用和加载状态见工作流与同步提示。</p>
        {preview === null ? null : (
          <figure ref={preparedPreviewFigure} data-nl-prepared-preview={preview.part.kind}>
            {preview.url === null ? (
              <PreparedTextView
                contentType={preview.descriptor.content_type}
                text={preview.text ?? ""}
              />
            ) : (
              /* No `controls`: the browser's own transport would run a second clock.
                 The element is a projection of the one clock, and the panel's own
                 transport below is the only thing that moves it. */
              <video
                ref={previewSlot}
                src={preview.url}
                playsInline
                preload="auto"
                muted={false}
                onEnded={() => {
                  clock.seek(Math.max(0, preview.descriptor.timeline.frame_count - 1));
                  stopPreviewClock();
                }}
                onError={() => {
                  stopPreviewClock();
                  setPreviewReason("预览无法播放：媒体读取失败。");
                }}
                onPause={() => { stopPreviewClock(); }}
              />
            )}
            <figcaption>
              {preview.label} · {preview.descriptor.timeline.fps.num}/{preview.descriptor.timeline.fps.den} ·
              {" "}{preview.descriptor.media_facts.kind}
            </figcaption>
            {preview.url === null ? null : (
              <>
                <div className="nl-preview-transport">
                  <button
                    type="button"
                    data-nl-preview-play={previewPlaying ? "playing" : "paused"}
                    onClick={() => { if (previewPlaying) pausePreview(); else playPreview(); }}
                  >
                    {previewPlaying ? "暂停" : "播放"}
                  </button>
                  <label className="nl-preview-transport" htmlFor="nl-preview-frame">
                    预览位置（帧）
                    <input
                      id="nl-preview-frame"
                      type="range"
                      min={0}
                      max={Math.max(0, preview.descriptor.timeline.frame_count - 1)}
                      value={Math.min(frame, Math.max(0, preview.descriptor.timeline.frame_count - 1))}
                      onChange={(event) => {
                        const next = Number(event.target.value);
                        clock.seek(next);
                        setFrame(next);
                      }}
                    />
                  </label>
                  <span className="nl-muted">第 {frame} 帧</span>
                  {preview.descriptor.media_facts.kind !== "video" ? null : (
                    <button type="button" data-nl-preview-fullscreen="true" onClick={() => {
                      const figure = preparedPreviewFigure.current;
                      if (!figure?.requestFullscreen) { setPreviewReason("当前浏览器不支持全屏审片，可继续在此播放。"); return; }
                      void figure.requestFullscreen().catch(() => setPreviewReason("未能进入全屏，请再次点击全屏审片，或继续在此播放。"));
                    }}>全屏审片</button>
                  )}
                </div>
              </>
            )}
            <button type="button" onClick={() => closePreview()}>退出预览</button>
          </figure>
        )}
        {previewReason === "" ? null : (
          <p className="nl-muted" role="status" data-nl-preview-reason="true">{previewReason}</p>
        )}
      </section>
    ) : null}

    {/* THE COVER PACKAGE REQUEST.
        It is one narrow action: the operator asks the Host for the cover package of the
        CURRENT run, and the request carries the run and nothing else. The offer exists
        only while the Host's own facts say the run is the personal profile, is still
        executable and has an accepted sample and adoption — the Host re-checks all of it
        before it writes anything, and a refusal writes nothing at all. */}
    {coverRequestAllowed ? (
      <section className="m5-section" aria-labelledby="m5-cover-request-title" data-nl-cover-request="section">
        <h3 id="m5-cover-request-title">封面候选</h3>
        <p className="m5-fineprint">
          请求只带当前运行的 run_id；封面由 Host 从已采用的素材派生，不会改动运行状态、闸门或交付状态。
        </p>
        <button type="button" data-nl-cover-request="request" disabled={busy === "cover-request"}
          onClick={() => { void requestCoverPackage(); }}>
          {busy === "cover-request" ? "正在请求封面候选包…" : "生成封面候选包"}
        </button>
        {coverRequest === null ? null : (
          <p role="status" className="nl-muted" data-nl-cover-request="status"
            data-nl-cover-request-status={coverRequest.status}>{coverRequest.message}</p>
        )}
        {coverRequest === null || coverRequest.covers.length === 0 ? null : (
          <ul className="nl-cover-candidates" data-nl-cover-request="candidates">
            {coverRequest.covers.map((entry) => (
              <li key={entry.cover_id} className="nl-cover-candidate">
                第 {entry.frame_index} 帧 · {entry.width}×{entry.height} · {entry.media_type} · {entry.sha256.slice(0, 12)}
              </li>
            ))}
          </ul>
        )}
        {coverSupplementAllowed ? (
          <div data-nl-cover-supplement="action">
            <p className="m5-fineprint">封面已通过审核。点击下方按钮才会将它封装为项目的新快照；这不会推进章节、闸门或交付。</p>
            <button type="button" data-nl-cover-supplement="publish" disabled={busy === "cover-publish"}
              onClick={() => { void publishCoverSupplement(); }}>
              {busy === "cover-publish" ? "正在封装封面…" : "封装已通过的封面"}
            </button>
          </div>
        ) : null}
        {coverSupplement === null ? null : (
          <p role="status" className="nl-muted" data-nl-cover-supplement="receipt">
            封面已封装到项目修订版 {coverSupplement.project_revision}（快照 {coverSupplement.snapshot_id.slice(0, 12)}）。交付仍需单独生成。
          </p>
        )}
      </section>
    ) : null}

    {review === null ? null : (
      <CreativeReviewPanel
        package={review}
        decision={reviewDecision}
        adoption={adoption}
        committedRevision={context?.project_revision ?? null}
        busy={busy === "review"}
        stale={reviewStale}
        {...(review.kind === "cover" ? { coverCandidates } : {})}
        selectedCoverSha256={coverSelection}
        onSelectCover={(entry) => setCoverSelection(entry.sha256)}
        onOpenPart={(part) => void openPreparedPart(part)}
        onAccept={() => void decideReview("accept")}
        onRequestChanges={() => void decideReview("changes_requested")}
        onReject={() => void decideReview("reject")}
        onAcceptAndAdopt={() => void decideReview("accept_and_adopt")}
      />
    )}

    {/* NL-013 D-06: the chapter locator and the feedback panel, in the observation
        layout. They read the current project and run only, and they approve nothing. */}
    {uiClient === undefined || feedbackRunId === null ? null : (
      <M5FeedbackLoop
        key={`${uiClient.projectId}:${feedbackRunId}`}
        client={uiClient}
        projectId={uiClient.projectId}
        runId={feedbackRunId}
        frameScope={feedbackFrameScope}
        onBringIntoEditing={bringFeedbackIntoEditing}
      />
    )}
    {feedbackNotice === "" ? null : (
      <p role="status" data-nl-feedback-handoff="true">{feedbackNotice}</p>
    )}

    <LocalAssetRegistrationPanel
      projectId={projection.project_id}
      candidates={candidates}
      inventory={localInventory}
      busy={busy === "local-asset"}
      error={busy === "local-asset" ? null : localAssetError}
      notice={localAssetNotice}
      requestKey={localAssetRequestKey}
      candidatePages={candidatesPages}
      inventoryPages={inventoryPages}
      hasMoreCandidates={candidatesCursor !== null}
      hasMoreInventory={inventoryCursor !== null}
      onLoadMoreCandidates={loadMoreCandidates}
      onLoadMoreInventory={loadMoreInventory}
      onRegister={registerLocalAsset}
      onRefresh={() => void loadLocalAssets()}
      narration={uiClient === undefined ? null : {
        projectId: uiClient.projectId,
        commitGeneration: `r${projection.revision}.c${projection.control_revision}`,
        prepare: (workUnitId, text, signal) => uiClient.prepareNarrationCandidate(workUnitId, text, signal),
        readStatus: (workUnitId, signal) => uiClient.readNarrationCandidateStatus(workUnitId, signal),
        onGuideToInventory: () => { void loadLocalAssets(); },
      }}
      {...(uiClient === undefined ? {} : { narrationKey: uiClient.projectId })}
    />

    <header className="m5-head">
      <h2>Narralens 导演面板</h2>
      <label className="m5-theme">主题
        <select aria-label="主题" value={theme}
          onChange={(event) => setTheme(event.target.value as "system" | "dark" | "light")}>
          <option value="system">跟随系统</option><option value="dark">深色</option><option value="light">浅色</option>
        </select>
      </label>
      <p className="m5-facts">
        <span>target {projection.project_id}</span>
        <span>{projection.format==='narralens.created-workbench@1.0'?'新建工程':`source ${projection.source_project_id}`}</span>
        <span>r{projection.revision} · c{projection.control_revision}</span>
        <span>{projection.frame_count} 帧 · 旁白 {projection.narration === "present" ? "有" : projection.narration === "absent" ? "无" : "未知"}</span>
      </p>
      {projection.format==='narralens.created-workbench@1.0'&&<p className="m5-note" role="note">个人 V1：点选一个时间轴镜头以核对原生版本。原生缩略图与波形暂不可用。请使用完整粗剪或成片预览审片；修改镜头、字幕或旁白时告诉 Agent，再在这里确认新版本。</p>}
      <p className="m5-phase" role="status" aria-live="polite">{projection.format==='narralens.created-workbench@1.0'?(projection.frame_count>0?'已有保存的制作内容；原生加载请查看同步状态':'尚未开始制作；原生版本待确认'):PHASE_LABELS[ui.phase] ?? ui.phase}</p>
    </header>

    {ui.error !== null && <div className="m5-error" role="alert" data-error-code={ui.error.code}>
      <b>{ui.error.code}</b>
      <span>{ui.error.message}</span>
      <small>{ui.error.next}</small>
      {ui.error.code === "HOST_RESOURCE_EXHAUSTED" || ui.error.code === "INTERNAL_ERROR" ? (
        <button type="button" onClick={() => { setStickyKey(`m5-${crypto.randomUUID()}`); uiStore.patch({ error: null }); }}>
          新建一次请求
        </button>
      ) : null}
    </div>}

    <section className="m5-section" aria-labelledby="m5-atlas-title">
      <h3 id="m5-atlas-title">镜头与章节</h3>
      <input id="narralens-atlas-search" type="search" placeholder="搜索镜头（按 / 聚焦）"
        aria-label="搜索镜头"
        value={ui.atlasQuery}
        onChange={(event) => uiStore.patch({ atlasQuery: event.target.value })} />
      {chapters.length > 0 ? <nav className="m5-chapters" aria-label="章节导航">
        {chapters.map((chapter) => <button type="button" key={chapter.id}
          data-chapter-id={chapter.id}
          onClick={() => { if (chapter.first !== undefined) selectClip(chapter.first.clip_id); }}>
          {chapter.title}
        </button>)}
      </nav> : null}
      <ul className="m5-atlas">
        {atlasClips.map((clip) => (
          <li key={clip.clip_id}>
            <button type="button" aria-pressed={selection?.clip_id === clip.clip_id}
              onClick={() => selectClip(clip.clip_id)}>
              <b>{projection.format==='narralens.created-workbench@1.0'?clipLabel(projection,clip):clip.clip_id}</b>
              <span>{projection.format==='narralens.created-workbench@1.0'?`${(clip.start_frame*projection.fps.den/projection.fps.num).toFixed(2)}–${(clip.end_frame_exclusive*projection.fps.den/projection.fps.num).toFixed(2)} 秒`:clip.source_shot_id === null ? "无源镜头" : `源 ${clip.source_shot_id}`}</span>
              <small>{clip.start_frame}—{clip.end_frame_exclusive} 帧</small>
            </button>
          </li>
        ))}
      </ul>
      {atlasClips.length === 0
        ? <p className="m5-fineprint" data-narralens-atlas="empty">没有匹配的镜头：这里不显示任何推测的结果。</p>
        : null}
      {selectionNotice?<p role="status" data-nl-selection-notice="true">{selectionNotice}</p>:null}
      <p className="m5-selection">
        {projection.format==='narralens.created-workbench@1.0'&&selection?.clip_id!==studioSelection?.clipId?'请求选区（待原生确认）':'当前选区'}：{selection === null ? "—" : `${selection.clip_id} [${selection.range.start_frame}, ${selection.range.end_frame_exclusive})`}
        {" · "}播放头 {frame} 帧
        {selectedClip === undefined ? "" : ` · ${selectedClip.kind}`}
      </p>
    </section>

    {projection.format==='narralens.created-workbench@1.0'?<ClipEditRequestPanel key={`m5-clip-edit:${clipDraftRevision}`} projection={projection} selection={selection} {...(nativeTransportState==='failed'?{nativeProblem:'原生状态上报失败，未重新发送旧事件；请从项目入口重新打开工程后再交接修改要求。'}:{})} nativeConfirmed={nativeTransportState==='settled'&&connection==='connected'&&!!selection&&studioSelection?.clipId===selection.clip_id&&!pendingClip.current&&nativeSyncState(context).state==='loaded'&&context?.snapshot_id===projection.active_snapshot_id&&context.source_digest===projection.source_digest&&context.current_selection?.start_frame===selection.range.start_frame&&context.current_selection?.end_frame_exclusive===selection.range.end_frame_exclusive}/>:null}

    {projection.format==='narralens.workbench@1.0'&&<><section className="m5-section" aria-labelledby="m5-proxy-title">
      <h3 id="m5-proxy-title">三路真实 proxy</h3>
      <p className="m5-fineprint">三路同时播放，只有一路持有音频焦点；离开视口的一路会暂停。</p>
      <div className="m5-proxies">
        {PROXY_MEDIA.map((name, index) => (
          <figure key={name} data-narralens-proxy={name}
            data-narralens-proxy-focus={index === focusedProxy ? "true" : "false"}
            onClick={() => setFocusedProxy(index)}>
            <video ref={(element) => { proxyRefs.current[index] = element; }}
              src={`/narralens/media/${name}`} muted={index !== focusedProxy}
              preload="auto" playsInline loop
              onError={(event) => { event.currentTarget.setAttribute("data-unavailable", "true"); }} />
            <figcaption>{name}</figcaption>
          </figure>
        ))}
      </div>
    </section>

    <section className="m5-section" aria-labelledby="m5-director-title">
      <h3 id="m5-director-title">比较与采用</h3>
      <label htmlFor="m5-source-comparison">已录制的 D4.1 提案</label>
      <input id="m5-source-comparison" value={sourceComparisonId}
        placeholder="comparison_…"
        onChange={(event) => setSourceComparisonId(event.target.value)} />
      <button type="button" className="m5-primary" disabled={busy !== "" || sourceComparisonId === ""}
        onClick={() => void runReplay()}>
        {busy === "replay" ? "正在复制已录制提案…" : "复制已录制提案到本工程"}
      </button>
      {replay !== undefined && (
        <div className="m5-proposals" role="tablist" aria-label="候选方案">
          <p className="m5-recorded">已录制提案（原始生成审计）· 来源 {replay.lineage.source_comparison_id}</p>
          {proposals.map((proposal) => (
            <article key={proposal.proposal_id} className="m5-proposal">
              <b>{proposal.title}</b>
              <p>{proposal.summary}</p>
              <small>{proposal.segments.length} 段 · {proposal.segments.map((segment) => segment.role).join(" → ")}</small>
            </article>
          ))}
        </div>
      )}
      <button type="button" disabled={busy !== "" || replay === undefined}
        onClick={() => void runMaterialize()}>
        {busy === "materialize" ? "正在素材化…" : "素材化"}
      </button>
      {materialization.materialization_id !== undefined && (
        <p className="m5-facts" data-materialization={String(materialization.materialization_id)}>
          素材化 {String(materialization.materialization_id)} · {String(materialization.state ?? "queued")}
        </p>
      )}
      <button type="button" className="m5-primary"
        disabled={busy !== "" || materialization.materialization_id === undefined}
        onClick={() => void runImpact()}>
        {busy === "impact" ? "正在计算影响…" : "计算影响"}
      </button>
      {impact !== undefined && (
        <div className="m5-impact" data-impact-id={impact.impact_id}>
          <b>影响</b>
          <span>锁 {impact.locks_checked.length} · 受影响片段 {impact.affected_ranges.length}</span>
          <small>影响 {impact.impact_id.slice(0, 12)}…</small>
        </div>
      )}
      <button type="button" className="m5-primary"
        disabled={busy !== "" || impact === undefined}
        onClick={() => void runAdopt()}>
        {busy === "adopt" ? "正在受控采用…" : "确认采用"}
      </button>
    </section>

    </>}

    <section className="m5-section" aria-labelledby="m5-locks-title">
      <h3 id="m5-locks-title">锁</h3>
      <ul className="m5-locks">
        {projection.active_locks.map((lock) => (
          <li key={lock.lock_id}>
            <b>{lock.lock_type} · {lock.scope}</b>
            <span>{lock.owner_label} · {lock.reason_code}</span>
            <small>{lock.start_frame}—{lock.end_frame_exclusive} 帧 · c{lock.control_revision}</small>
            <button type="button" disabled={projection.format!=='narralens.workbench@1.0'} onClick={() => void releaseLock(lock.lock_id)}>显式释放</button>
          </li>
        ))}
      </ul>
      <button type="button" disabled={busy !== ""||projection.format!=='narralens.workbench@1.0'} onClick={() => void createLock()}>
        {busy === "lock" ? "正在加锁…" : "加项目级画面锁"}
      </button>
    </section>

    <section className="m5-section" aria-labelledby="m5-history-title">
      <h3 id="m5-history-title">历史</h3>
      <ul className="m5-history">
        {projection.history.map((entry) => (
          <li key={`${entry.revision}-${entry.transaction_id}`}>
            <b>r{entry.revision} · {entry.kind}</b>
            <small>{entry.snapshot_id.slice(0, 12)}…</small>
          </li>
        ))}
      </ul>
      <div className="m5-history-actions">
        <button type="button" disabled={busy !== ""||projection.format!=='narralens.workbench@1.0'} onClick={() => void runIntent("undo")}>
          {busy === "undo" ? "正在生成恢复意图…" : "准备撤回"}
        </button>
        <button type="button" disabled={busy !== ""||projection.format!=='narralens.workbench@1.0'} onClick={() => void runIntent("redo")}>
          {busy === "redo" ? "正在生成恢复意图…" : "准备重做"}
        </button>
      </div>
      {restoreIntent !== null && (
        <div className="m5-impact" data-narralens-restore-intent={restoreIntent.target_snapshot_id}>
          <b>已生成恢复意图</b>
          <span>目标快照 {restoreIntent.target_snapshot_id.slice(0, 12)}…</span>
          <small>意图不是撤回：仍需计算影响并再次确认。</small>
          <button type="button" disabled={busy !== ""} onClick={() => void runRestoreImpact()}>
            {busy === "restore-impact" ? "正在计算恢复影响…" : "计算恢复影响"}
          </button>
          <button type="button" className="m5-primary" disabled={busy !== "" || impact === undefined}
            onClick={() => void runRestore()}>
            {busy === "restore" ? "正在恢复…" : "确认恢复"}
          </button>
        </div>
      )}
      <p className="m5-fineprint">撤回与重做只生成恢复意图，仍需计算影响并再次确认。</p>
    </section>
  </div>;
}
