import { useEffect, useRef } from "react";
import type {
  HealthMetric,
  HealthRead,
  JobReceipt,
  ServiceHealth,
  Workflow,
  WorkflowNode,
  WorkflowRun,
} from "../../contracts/agent-driven-types.js";
import { STAGE_LABELS } from "../observation/WorkflowTopBar.js";
import { JobCancelControl, type JobCancelPort } from "../observation/JobCancelControl.js";

/**
 * The R4 system control panel.
 *
 * It is a **non-modal** aside: no backdrop, no focus trap, and it never takes the focus
 * when it opens. The editor stays usable while it is open — that is the whole point of
 * the R4 layout, where the operator keeps refining a shot while the panel is showing.
 *
 * Two rules govern what it shows and what it may do:
 *
 * - **A stale sample is unknown.** The health contract samples every five seconds and
 *   treats a sample older than fifteen seconds as unknown. A sample that says "ready" but
 *   has expired is shown as unknown, and so is a sample from the future or one whose
 *   timestamp cannot be read at all.
 * - **Shared services are read-only.** The panel never offers to restart, unload or clear
 *   a shared instance. And in this round there is no model mutation at all: `A` does not
 *   authorize a runtime write, so the model section states that it is unverified and
 *   offers no control.
 *
 * Every action is delegated to an optional MAIN callback. The component never executes a
 * system command itself.
 *
 * A third rule governs the optional run/workflow facts (NL-009):
 *
 * - **A fact that was not read back is unknown.** The run and workflow sections only ever
 *   repeat what the Host reported. When the connection is down, or when nothing was read
 *   back at all, every line says so — an older "succeeded" is never presented as the
 *   present state, and neither an attempt counter nor the presence of the retry button is
 *   ever read as proof that a retry worked.
 */

export interface SystemControlActions {
  /** Re-checks the readiness of one service. A read-only probe. */
  readonly onCheckService?: (serviceId: string) => void;
  /** Re-checks the dependencies of the blocked work. A read-only probe. */
  readonly onCheckDependencies?: () => void;
}

export interface SystemControlPanelProps {
  /** The latest health sample, or `null` when nothing has been observed yet. */
  readonly health: HealthRead | null;
  /** The current time in epoch milliseconds, used for the staleness rule. */
  readonly nowMs: number;
  /** Whether the panel is open. */
  readonly open: boolean;
  /** Called when the user closes the panel. */
  readonly onClose?: () => void;
  /** The optional MAIN callbacks. */
  readonly actions?: SystemControlActions;
  /** A note about the current blocker. */
  readonly impact?: string;
  /** Health samples are historical while the workbench connection is down. */
  readonly observationUnavailable?: boolean;
  /** Navigates to the existing retry/authorization action for this Run. */
  readonly onLocateRetry?: () => void;
  /**
   * The Run that was read back, or `null` when the read returned nothing.
   *
   * Omitted entirely means "this caller does not show run facts", which keeps the panel
   * exactly as it was before NL-009.
   */
  readonly run?: WorkflowRun | null;
  /** The workflow that was read back, or `null` when the read returned nothing. */
  readonly workflow?: Workflow | null;
  /**
   * NL-011-B · the project this panel is showing, the active Jobs that were read back and
   * the port over the existing `job.cancel`.
   *
   * Omitted entirely means "this caller does not offer a cancellation", which keeps the
   * panel exactly as it was before NL-011. A cancellation is a WRITE: it is never offered
   * from a cached sample, and never while the connection is not known to be live.
   */
  readonly projectId?: string;
  readonly jobs?: readonly JobReceipt[] | null;
  readonly cancel?: JobCancelPort;
}

/** The stale threshold of the contract. */
export const DEFAULT_STALE_AFTER_MS = 15000;

/**
 * The state of a service as the panel shows it.
 *
 * A sample is only usable when it can be read, is not from the future, is inside the
 * stale window and has not passed its own expiry. Anything else is `unknown`: the panel
 * shows what it knows, and what it knows in those cases is nothing.
 */
export function effectiveServiceState(
  service: ServiceHealth,
  nowMs: number,
  staleAfterMs: number = DEFAULT_STALE_AFTER_MS,
): ServiceHealth["state"] {
  const sampledAt = Date.parse(service.sampled_at);
  if (Number.isNaN(sampledAt)) return "unknown";
  if (sampledAt > nowMs) return "unknown";
  if (nowMs - sampledAt > staleAfterMs) return "unknown";
  const expiresAt = Date.parse(service.expires_at);
  if (Number.isNaN(expiresAt) || nowMs >= expiresAt) return "unknown";
  return service.state;
}

const SERVICE_STATE_LABEL: Readonly<Record<ServiceHealth["state"], string>> = {
  starting: "启动中",
  ready: "就绪",
  degraded: "降级",
  stopped: "已停止",
  unknown: "未知",
};

const MODEL_CONFIG_ID = "model-cosyvoice3";
const SERVICE_NAMES: Readonly<Record<string, string>> = {
  host: "Narralens Host",
  openfilm: "OpenFilm",
  credentials: "本机工作台授权",
  "video-production": "本机视频制作",
  draqiva: "Draqiva 配音",
  comfyui: "ComfyUI",
};

/** The states of a Run, as the contract defines them. */
const RUN_STATE_LABEL: Readonly<Record<WorkflowRun["state"], string>> = {
  ready: "尚未开始",
  running: "进行中",
  waiting_user: "等待你的决定",
  waiting_agent: "等待 Agent",
  waiting_resource: "等待资源",
  blocked: "已阻塞",
  paused: "已暂停",
  reconciling: "校准中",
  completed: "已完成",
  failed: "失败",
  cancelled: "已取消",
};

/**
 * The states of a workflow node.
 *
 * The wording is the workflow bar's own wording: the same fact must not read differently
 * in two places. It is repeated here because that map is private to the bar.
 */
const NODE_STATE_LABEL: Readonly<Record<WorkflowNode["state"], string>> = {
  pending: "待开始",
  running: "进行中",
  waiting_user: "待你决定",
  succeeded: "已完成",
  failed: "失败",
  cancelled: "已取消",
  stale: "已过期",
  unknown: "未知",
};

/** The state of a Run authorization, exactly as it was read. */
const AUTHORIZATION_LABEL: Readonly<Record<"active" | "revoked" | "expired", string>> = {
  active: "有效",
  revoked: "已撤销",
  expired: "已过期",
};

/** What the panel says when it holds a fact it cannot vouch for. */
const UNKNOWN_CURRENT = "未知（未取得当前状态）";
const UNKNOWN_UNREAD = "未知（未读回）";

/**
 * The step the read facts point at.
 *
 * The choice is made from the node states alone, in a fixed order, and never from prose:
 * what is running, then what waits for the user, then what failed, went stale or was
 * cancelled, then what has not started, then what could not be read. When nothing is
 * left, the furthest step that finished is shown — otherwise a step that recovered would
 * vanish from the panel exactly when its recovery is the thing worth reading.
 */
export function selectCurrentNode(nodes: readonly WorkflowNode[]): WorkflowNode | undefined {
  const finished = nodes.filter((node) => node.state === "succeeded");
  return nodes.find((node) => node.state === "running")
    ?? nodes.find((node) => node.state === "waiting_user")
    ?? nodes.find((node) => node.state === "failed" || node.state === "stale" || node.state === "cancelled")
    ?? nodes.find((node) => node.state === "pending")
    ?? nodes.find((node) => node.state === "unknown")
    ?? finished[finished.length - 1];
}

/**
 * The recovery result of one node, told from the facts.
 *
 * The state decides whether anything succeeded; the attempt counter only says how many
 * tries there have been. A second attempt that is still running therefore reads as a
 * retry in progress, never as a recovery.
 */
export function describeNodeRecovery(node: WorkflowNode): string {
  const retry = node.attempt > 1;
  switch (node.state) {
    case "succeeded":
      return retry ? `恢复完成：第 ${node.attempt} 次尝试已成功` : "首次尝试已完成";
    case "running":
      return retry ? `重试进行中：第 ${node.attempt} 次尝试，尚无结果` : "首次尝试进行中，尚无结果";
    case "failed":
      return retry ? `第 ${node.attempt} 次尝试失败，待处理` : "首次尝试失败，待处理";
    case "waiting_user":
      return "等待你的决定";
    case "pending":
      return "尚未开始";
    case "cancelled":
      return "已取消";
    case "stale":
      return "已过期，待处理";
    default:
      return "未知";
  }
}


export function SystemControlPanel(props: SystemControlPanelProps) {
  const headingRef = useRef<HTMLHeadingElement | null>(null);
  const openerRef = useRef<HTMLElement | null>(null);
  const wasOpen = useRef(false);

  useEffect(() => {
    // The panel is not modal, so opening it must not steal the focus. The heading is only
    // given a tab stop so that a keyboard user can reach it deliberately.
    if (headingRef.current !== null) headingRef.current.tabIndex = -1;
  }, [props.open]);

  useEffect(() => {
    if (props.open && !wasOpen.current) {
      const active = document.activeElement;
      openerRef.current = active instanceof HTMLElement ? active : null;
    }
    if (!props.open && wasOpen.current) {
      // The host integration returns the focus to whatever opened the panel.
      openerRef.current?.focus();
      openerRef.current = null;
    }
    wasOpen.current = props.open;
  }, [props.open]);

  useEffect(() => {
    if (!props.open) return undefined;
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === "Escape") {
        if (document.querySelector('[role="dialog"][aria-modal="true"]')) return;
        event.stopPropagation();
        props.onClose?.();
      }
    };
    document.addEventListener("keydown", onKeyDown, true);
    return () => document.removeEventListener("keydown", onKeyDown, true);
  }, [props.open, props.onClose]);

  if (!props.open) return null;

  const staleAfterMs = props.health?.stale_after_ms ?? DEFAULT_STALE_AFTER_MS;
  const samples = props.health?.services ?? [];
  const services = samples.filter((service) => service.service_id !== MODEL_CONFIG_ID);
  const model = samples.find((service) => service.service_id === MODEL_CONFIG_ID);
  const stateOf = (service: ServiceHealth) => props.observationUnavailable
    ? "unknown" : effectiveServiceState(service, props.nowMs, staleAfterMs);
  const owned = services.filter((service) => service.ownership === "owned");
  const affected = owned.find((service) => stateOf(service) === "degraded" || stateOf(service) === "stopped");
  const impact = props.impact ?? (affected
    ? `${SERVICE_NAMES[affected.service_id] ?? affected.service_id}异常，相关操作可能暂不可用。`
    : !owned.length || owned.some((service) => stateOf(service) !== "ready")
      ? "当前依赖状态尚未确认。"
      : "当前采样中未发现本项目服务异常。");
  const verifiedModel = model && stateOf(model) === "ready"
    ? /^configuration_verified:([a-zA-Z0-9._-]{1,80})$/.exec(model.reason)?.[1] : undefined;

  // The run facts. They are shown only when a caller passes them, and every line is
  // unknown unless the fact behind it was actually read back just now.
  const run = props.run ?? null;
  const workflow = props.workflow ?? null;
  const showsRunFacts = props.run !== undefined || props.workflow !== undefined;
  const unavailable = props.observationUnavailable === true;
  const unknownText = unavailable ? UNKNOWN_CURRENT : UNKNOWN_UNREAD;
  const openGates = run === null
    ? []
    : run.gates.filter((gate) => gate.state === "pending" || gate.state === "blocked");
  const currentNode = workflow === null ? undefined : selectCurrentNode(workflow.nodes);
  // A fact that is absent because nothing was read back is unknown; a fact that is absent
  // because the read holds no step at all is stated as such. A lost connection wins over
  // both: what the last read held is not what is true now.
  const withoutNode = unavailable || workflow === null ? unknownText : "未读到可显示的步骤";

  const runLines: ReadonlyArray<readonly [string, string]> = [
    ["state", unavailable || run === null ? `运行状态：${unknownText}` : `运行状态：${RUN_STATE_LABEL[run.state]}`],
    ["waiting", unavailable || run === null
      ? `等待原因：${unknownText}`
      : openGates.length === 0
        ? "等待原因：未读到等待中的原因"
        : `等待原因：${openGates.map((gate) => `${gate.kind} · ${gate.reason}`).join("；")}`],
    ["authorization", unavailable || run === null
      ? `授权：${unknownText}`
      : run.authorization === null
        ? "授权：尚未授权"
        : `授权：${AUTHORIZATION_LABEL[run.authorization.state]}`],
    ["step", unavailable || workflow === null
      ? `当前步骤：${unknownText}`
      : currentNode === undefined
        ? "当前步骤：未读到可显示的步骤"
        : `当前步骤：${STAGE_LABELS[currentNode.node_id] ?? currentNode.node_id} · ${NODE_STATE_LABEL[currentNode.state]}`],
    ["step-reason", unavailable || currentNode === undefined
      ? `已读取原因：${withoutNode}`
      : `已读取原因：${currentNode.reason}`],
    ["attempt", unavailable || currentNode === undefined
      ? `已有尝试编号：${withoutNode}`
      : `已有尝试编号：${currentNode.attempt}`],
    ["recovery", unavailable || currentNode === undefined
      ? `恢复结果：${withoutNode}`
      : `恢复结果：${describeNodeRecovery(currentNode)}`],
  ];

  return (
    <aside className="nl-system-panel" aria-labelledby="nl-system-title">
      <header className="nl-system-head">
        <div>
          <h2 id="nl-system-title" ref={headingRef}>系统控制</h2>
          <p>独立面板 · 可继续编辑</p>
        </div>
        {props.onClose === undefined ? null : (
          <button type="button" onClick={props.onClose} aria-label="关闭系统面板">关闭</button>
        )}
      </header>

      <section aria-labelledby="nl-system-services">
        <h3 id="nl-system-services">本机服务</h3>
        {services.length === 0 ? (
          <p className="nl-muted">尚未采到健康样本。状态未知。</p>
        ) : (
          <ul className="nl-service-list">
            {services.map((service) => {
              const state = stateOf(service);
              return (
                <li key={service.service_id} className="nl-service-row">
                  <strong>{SERVICE_NAMES[service.service_id] ?? service.service_id}</strong>
                  <span>
                    {SERVICE_STATE_LABEL[state]}
                    {state === "unknown" && service.state !== "unknown" ? "（未取得当前状态）" : ""}
                    {state === "degraded" && service.reason === "provider_unreachable" ? "（Host 未获得有效应答）" : ""}
                  </span>
                  <span className="nl-muted">{service.ownership === "shared" ? "共享 · 只读" : "本项目所有"}</span>
                  {service.ownership === "shared" ? null : (
                    <button
                      type="button"
                      disabled={props.actions?.onCheckService === undefined}
                      onClick={() => props.actions?.onCheckService?.(service.service_id)}
                    >
                      读取最新状态
                    </button>
                  )}
                  {service.metrics.length === 0 ? null : (
                    <ul className="nl-metric-list">
                      {service.metrics.map((metric) => (
                        <li key={`${service.service_id}-${metric.unit}-${metric.source}`}>
                          {describeMetric(metric)}
                        </li>
                      ))}
                    </ul>
                  )}
                </li>
              );
            })}
          </ul>
        )}
        <p className="nl-muted">不管理共享实例，不擅自重启、卸载或清队列。</p>
      </section>

      <section aria-labelledby="nl-system-models">
        <h3 id="nl-system-models">模型与工作流</h3>
        <ul>
          <li>CosyVoice3 配音 · {verifiedModel ? `配置已验证（${verifiedModel}）` : "配置未确认"} · 装载状态未上报</li>
          <li>ComfyUI 生图 · 模型装载状态未上报</li>
        </ul>
      </section>

      {showsRunFacts ? (
        <section aria-labelledby="nl-system-run">
          <h3 id="nl-system-run">本次制作状态</h3>
          <ul>
            {runLines.map(([key, text]) => (
              <li key={key} data-nl-run-fact={key}>{text}</li>
            ))}
          </ul>
          <p className="nl-muted">只复述已读回的 Host 事实；未读回或连接中断时显示未知。</p>
          {props.projectId === undefined ? null : (
            <JobCancelControl
              projectId={props.projectId}
              runId={run?.run_id ?? null}
              jobs={props.jobs ?? null}
              {...(props.cancel === undefined ? {} : { cancel: props.cancel })}
              unavailable={unavailable}
            />
          )}
        </section>
      ) : null}

      <section aria-labelledby="nl-system-recovery">
        <h3 id="nl-system-recovery">受影响的创作事项</h3>
        <p className="nl-muted" data-nl-system-impact>{impact}</p>
        <button
          type="button"
          disabled={props.actions?.onCheckDependencies === undefined}
          onClick={() => props.actions?.onCheckDependencies?.()}
        >
          读取依赖状态
        </button>
        {props.onLocateRetry ? <button type="button" onClick={props.onLocateRetry}>前往重试当前制作</button> : null}
        <p className="nl-muted">刷新读取 Host 最新采样。共享服务由所属项目管理。</p>
      </section>
    </aside>
  );
}

/**
 * A metric, told truthfully.
 *
 * A metric without a value is unknown, and it is shown as unknown. A metric that was not
 * sampled at all says so rather than showing a zero.
 */
export function describeMetric(metric: HealthMetric): string {
  if (metric.value === null) {
    return metric.source === "unavailable" ? "未知（未采集）" : "未知";
  }
  return `${metric.value} ${metric.unit === "percent" ? "%" : metric.unit === "bytes" ? "字节" : ""}`.trim();
}
