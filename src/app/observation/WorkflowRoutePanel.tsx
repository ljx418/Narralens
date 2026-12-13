import { useEffect, useRef, useState } from "react";
import type { AgentWorkbenchClient } from "../agent-workbench-client.js";
import type {
  WorkflowRouteDefinition,
  WorkflowRouteVersion,
} from "../../contracts/workflow-route-contract.js";

/**
 * NL-008 · the workflow route card and its version impact.
 *
 * The panel shows the candidate routes this creator actually owns, lets one be chosen, and
 * states what a chart-accent revision would change before anything is saved. Five rules
 * shape it:
 *
 * - **Collapsed by default, and the list is really read.** Nothing is fetched before the
 *   card is opened, and what is listed is exactly what the Host returned. An empty answer
 *   is shown as an empty answer; no candidate is ever invented here.
 * - **The revision changes one field.** The only editable value is the chart accent of the
 *   chosen route. The impact block names the field and shows the value before and after it;
 *   the title, the narrative order, the stages and the fixed executor are not touched.
 * - **Saving adds a draft version, and publishes nothing.** A save is a `saveWorkflowRoute`
 *   call and nothing else: no publish, no run authorization, no render, no pre-computed
 *   digest. The new version is whatever the Host answered.
 * - **Publishing binds the snapshot on screen.** The publish call carries the template, the
 *   version and the digest that are displayed — never a recomputed or remembered one — and
 *   an answer that names another snapshot is refused rather than shown as published.
 * - **A failure keeps what is on screen.** A refused read, save or publish leaves the shown
 *   version in place, tells the reason, and can be retried under the same request key.
 *
 * The Host owns the draft data, the authorization and the final media. This component
 * performs no Host work, no generation, no rendering and no window or focus operation.
 */

/** The two closed accents the reviewed definition allows. There is no free-form colour. */
export type WorkflowRouteAccent = WorkflowRouteDefinition["chart_accent"];
export type WorkflowRouteNarrative = WorkflowRouteDefinition["narrative"];

/** The save request, exactly as the client method takes it. */
export interface WorkflowRouteSaveInput {
  readonly template_id: string | null;
  readonly expected_version: number;
  readonly definition: WorkflowRouteDefinition;
  readonly idempotency_key: string;
}

/** The publish request, exactly as the client method takes it. */
export interface WorkflowRoutePublishInput {
  readonly template_id: string;
  readonly expected_version: number;
  readonly definition_sha256: string;
  readonly idempotency_key: string;
}

/** The four client methods MAIN wires onto `AgentWorkbenchClient`. */
export interface WorkflowRouteClientMethods {
  listWorkflowRoutes(signal?: AbortSignal): Promise<WorkflowRouteVersion[]>;
  readWorkflowRoute(templateId: string, version: number): Promise<WorkflowRouteVersion>;
  saveWorkflowRoute(input: WorkflowRouteSaveInput): Promise<WorkflowRouteVersion>;
  publishWorkflowRoute(input: WorkflowRoutePublishInput): Promise<WorkflowRouteVersion>;
}

/** The names of those four methods. */
export type WorkflowRouteClientMethodName =
  | "listWorkflowRoutes"
  | "readWorkflowRoute"
  | "saveWorkflowRoute"
  | "publishWorkflowRoute";

/**
 * The client this panel needs, expressed as the `Pick` of `AgentWorkbenchClient` MAIN wires.
 *
 * The `& keyof AgentWorkbenchClient` guard keeps the `Pick` compiling while the four methods
 * are still MAIN's to add: until a name exists on the client the `Pick` contributes nothing,
 * and the declared method shape below is what the panel actually calls. Once MAIN adds all
 * four, this is exactly `Pick<AgentWorkbenchClient, the four names> & the declared shape`, so
 * a client whose signatures disagree with the declared shape is refused at the wiring site.
 */
export type WorkflowRouteClient =
  Pick<AgentWorkbenchClient, WorkflowRouteClientMethodName & keyof AgentWorkbenchClient>
  & WorkflowRouteClientMethods;

export interface WorkflowRoutePanelProps {
  /** The workbench client, narrowed to the four workflow-route methods. */
  readonly client: WorkflowRouteClient;
}

const ACCENTS: readonly WorkflowRouteAccent[] = ["amber", "teal"];

const ACCENT_LABEL: Readonly<Record<WorkflowRouteAccent, string>> = {
  amber: "琥珀",
  teal: "青绿",
};

const NARRATIVE_LABEL: Readonly<Record<WorkflowRouteNarrative, string>> = {
  evidence_first: "先看证据，再讲机制",
  concept_first: "先讲机制，再看证据",
};

function describeFailure(reason: unknown): string {
  if (reason instanceof Error && reason.message !== "") return reason.message;
  if (typeof reason === "string" && reason !== "") return reason;
  return "未知原因";
}

export function WorkflowRoutePanel(props: WorkflowRoutePanelProps) {
  const { client } = props;
  const [expanded, setExpanded] = useState(false);
  const [routes, setRoutes] = useState<readonly WorkflowRouteVersion[] | null>(null);
  const [listing, setListing] = useState(false);
  const [listFailure, setListFailure] = useState<string | null>(null);
  const [viewing, setViewing] = useState<WorkflowRouteVersion | null>(null);
  const [reading, setReading] = useState(false);
  const [readFailure, setReadFailure] = useState<{ readonly version: number; readonly message: string } | null>(null);
  const [accentChoice, setAccentChoice] = useState<WorkflowRouteAccent | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveFailure, setSaveFailure] = useState<string | null>(null);
  const [publishing, setPublishing] = useState(false);
  const [publishFailure, setPublishFailure] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [requestKey, setRequestKey] = useState<string | null>(null);

  const mounted = useRef(true);
  const listAbort = useRef<AbortController | null>(null);
  /** One request key per intended command: a retry reuses it, a changed command does not. */
  const commandKeys = useRef(new Map<string, string>());

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      listAbort.current?.abort();
    };
  }, []);

  const keyFor = (intent: string): string => {
    const existing = commandKeys.current.get(intent);
    if (existing !== undefined) return existing;
    const key = `nl-route-${crypto.randomUUID()}`;
    commandKeys.current.set(intent, key);
    return key;
  };

  const listRoutes = async (): Promise<void> => {
    listAbort.current?.abort();
    const controller = new AbortController();
    listAbort.current = controller;
    setListing(true);
    setListFailure(null);
    try {
      const answer = await client.listWorkflowRoutes(controller.signal);
      if (!mounted.current || controller.signal.aborted) return;
      setRoutes(answer);
    } catch (reason) {
      if (!mounted.current || controller.signal.aborted) return;
      setListFailure(describeFailure(reason));
    } finally {
      if (mounted.current && !controller.signal.aborted) setListing(false);
    }
  };

  const toggle = (): void => {
    const next = !expanded;
    setExpanded(next);
    // The list is read once, on the first opening; "重新读取路线" reads it again.
    if (next && routes === null && !listing) void listRoutes();
  };

  const select = (route: WorkflowRouteVersion): void => {
    setViewing(route);
    setAccentChoice(null);
    setReadFailure(null);
    setSaveFailure(null);
    setPublishFailure(null);
    setNotice(null);
    setRequestKey(null);
  };

  const readVersion = async (version: number): Promise<void> => {
    if (viewing === null) return;
    const templateId = viewing.template_id;
    setReading(true);
    setReadFailure(null);
    setNotice(null);
    try {
      const answer = await client.readWorkflowRoute(templateId, version);
      if (!mounted.current) return;
      if (answer.template_id !== templateId || answer.version !== version) {
        setReadFailure({ version, message: "读回的版本与请求的版本不一致，未替换当前显示。" });
        return;
      }
      setViewing(answer);
      setAccentChoice(null);
      setSaveFailure(null);
      setPublishFailure(null);
    } catch (reason) {
      if (!mounted.current) return;
      setReadFailure({ version, message: describeFailure(reason) });
    } finally {
      if (mounted.current) setReading(false);
    }
  };

  const save = async (): Promise<void> => {
    if (viewing === null || accentChoice === null) return;
    if (accentChoice === viewing.definition.chart_accent) return;
    // The revision changes the accent and nothing else: the title, the narrative order and
    // the stage graph are carried over exactly as they were read.
    const definition: WorkflowRouteDefinition = { ...viewing.definition, chart_accent: accentChoice };
    const intent = `save|${viewing.template_id}|${viewing.version}|${JSON.stringify(definition)}`;
    const idempotency_key = keyFor(intent);
    setSaving(true);
    setSaveFailure(null);
    setNotice(null);
    setRequestKey(idempotency_key);
    try {
      const answer = await client.saveWorkflowRoute({
        template_id: viewing.template_id,
        expected_version: viewing.version,
        definition,
        idempotency_key,
      });
      if (!mounted.current) return;
      if (answer.template_id !== viewing.template_id || !(answer.version > viewing.version)) {
        setSaveFailure("保存结果与所保存的路线不一致，未替换当前显示。");
        return;
      }
      commandKeys.current.delete(intent);
      setViewing(answer);
      setRoutes((current) => current === null
        ? current
        : current.map((route) => (route.template_id === answer.template_id ? answer : route)));
      setAccentChoice(null);
      setNotice(answer.published
        ? `已保存修订：Host 报告新版本 v${answer.version} 已发布。`
        : `已保存修订：新增草稿版本 v${answer.version}，尚未发布，也不会自动用于执行授权。`);
    } catch (reason) {
      if (!mounted.current) return;
      setSaveFailure(describeFailure(reason));
    } finally {
      if (mounted.current) setSaving(false);
    }
  };

  const publish = async (): Promise<void> => {
    if (viewing === null || viewing.published) return;
    // The publish binds the snapshot that is on screen: its template, its version and its
    // own digest. Nothing here recomputes a digest.
    const intent = `publish|${viewing.template_id}|${viewing.version}|${viewing.definition_sha256}`;
    const idempotency_key = keyFor(intent);
    setPublishing(true);
    setPublishFailure(null);
    setNotice(null);
    setRequestKey(idempotency_key);
    try {
      const answer = await client.publishWorkflowRoute({
        template_id: viewing.template_id,
        expected_version: viewing.version,
        definition_sha256: viewing.definition_sha256,
        idempotency_key,
      });
      if (!mounted.current) return;
      if (answer.template_id !== viewing.template_id
        || answer.version !== viewing.version
        || answer.definition_sha256 !== viewing.definition_sha256) {
        setPublishFailure("发布结果与所示快照不一致，未把当前显示标为已发布。");
        return;
      }
      commandKeys.current.delete(intent);
      setViewing(answer);
      setRoutes((current) => current === null
        ? current
        : current.map((route) => (route.template_id === answer.template_id ? answer : route)));
      setNotice(`已发布所示快照 v${answer.version}。`);
    } catch (reason) {
      if (!mounted.current) return;
      setPublishFailure(describeFailure(reason));
    } finally {
      if (mounted.current) setPublishing(false);
    }
  };

  const latest = viewing === null || routes === null
    ? null
    : routes.find((route) => route.template_id === viewing.template_id) ?? null;
  const isLatest = viewing !== null && latest !== null && viewing.version === latest.version;
  const accentBefore = viewing === null ? null : viewing.definition.chart_accent;
  const accentChanged = viewing !== null && accentChoice !== null && accentChoice !== viewing.definition.chart_accent;
  const busy = listing || reading || saving || publishing;

  return (
    <section className="nl-route-panel m5-section" aria-label="路线卡与版本影响">
      <header>
        <h3>路线卡与版本影响</h3>
        <button type="button" aria-expanded={expanded} onClick={toggle}>
          {expanded ? "收起路线卡" : "展开路线卡"}
        </button>
      </header>

      {expanded ? (
        <div data-nl-route-body="true">
          <p className="nl-muted">
            选择一条候选路线，查看重点色和已发布版本。
          </p>

          {listing ? <p className="nl-muted" role="status">正在读取候选路线…</p> : null}
          {listFailure === null ? null : (
            <p role="alert" data-nl-route-list-failure="true">
              读取候选路线失败：{listFailure}。已保留当前显示，可用“重新读取路线”重试。
            </p>
          )}

          {routes === null ? null : routes.length === 0 ? (
            <p className="nl-muted" data-nl-route-empty="true">
              还没有候选路线：这里不会显示任何推测出来的路线。
            </p>
          ) : (
            <fieldset className="nl-route-options">
              <legend>按名称与叙事顺序对比候选路线（共 {routes.length} 条）</legend>
              {routes.map((route) => (
                <label key={route.template_id} data-nl-route-option={route.template_id}>
                  <input
                    type="radio"
                    name="nl-workflow-route"
                    value={route.template_id}
                    checked={viewing !== null && viewing.template_id === route.template_id}
                    onChange={() => select(route)}
                  />
                  <span>{route.definition.title}</span>
                  <small className="nl-muted">
                    {" "}{NARRATIVE_LABEL[route.definition.narrative]} · v{route.version}
                    {" "}· {route.published ? "已发布" : "未发布"}
                  </small>
                </label>
              ))}
            </fieldset>
          )}
          {routes === null && listFailure === null ? null : (
            <button type="button" onClick={() => void listRoutes()} disabled={listing}>重新读取路线</button>
          )}

          {viewing === null ? (
            <p className="nl-muted">选择一条路线后，这里显示它的版本与重点色。</p>
          ) : (
            <section aria-label="所选路线" data-nl-route-view={viewing.template_id}>
              <h4>{viewing.definition.title}</h4>
              <p data-nl-route-viewing-state={isLatest ? "latest" : "history"}>
                {isLatest
                  ? `正在查看 v${viewing.version}（最新版本）。`
                  : `正在查看 v${viewing.version}（历史版本）${latest === null ? "" : `，最新版本为 v${latest.version}`}。`}
              </p>
              <dl>
                <dt>版本</dt>
                <dd data-nl-route-version={viewing.version}>v{viewing.version}</dd>
                <dt>重点色</dt>
                <dd data-nl-route-accent={viewing.definition.chart_accent}>
                  {viewing.definition.chart_accent} · {ACCENT_LABEL[viewing.definition.chart_accent]}
                </dd>
                <dt>叙事顺序</dt>
                <dd>{NARRATIVE_LABEL[viewing.definition.narrative]}</dd>
                <dt>摘要</dt>
                <dd data-nl-route-sha={viewing.definition_sha256}>{viewing.definition_sha256}</dd>
                <dt>固定执行器</dt>
                <dd>
                  {viewing.executor.template_id}@{viewing.executor.template_version}
                  {" "}· {viewing.executor.execution_digest}
                </dd>
              </dl>

              <p data-nl-route-authorization={viewing.published ? "published" : "draft"}>
                发布状态：{viewing.published ? "已发布" : "未发布（草稿）"}；执行授权：
                {viewing.published
                  ? "该版本可以被本轮制作的执行授权绑定。"
                  : "该版本尚不能被本轮制作的执行授权绑定。"}
              </p>
              <p className="nl-muted">
                授权与成片由 MAIN 的流程决定：这里不发起渲染，保存也不会预先发布。
              </p>

              <div className="nl-route-versions">
                {viewing.parent_version === null ? null : (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void readVersion(viewing.parent_version!)}
                  >
                    读回上一版本 v{viewing.parent_version}
                  </button>
                )}
                {isLatest || latest === null ? null : (
                  <button type="button" disabled={busy} onClick={() => void readVersion(latest.version)}>
                    回到最新版本 v{latest.version}
                  </button>
                )}
              </div>
              {reading ? <p className="nl-muted" role="status">正在读回版本…</p> : null}
              {readFailure === null ? null : (
                <p role="alert" data-nl-route-read-failure={readFailure.version}>
                  读回 v{readFailure.version} 失败：{readFailure.message}。已保留当前显示，可重试。
                  <button type="button" disabled={busy} onClick={() => void readVersion(readFailure.version)}>
                    重试读回 v{readFailure.version}
                  </button>
                </p>
              )}

              {isLatest ? (
                <fieldset className="nl-route-accent">
                  <legend>选择重点色（只改已选图解中的重点色）</legend>
                  {ACCENTS.map((accent) => (
                    <label key={accent}>
                      <input
                        type="radio"
                        name="nl-workflow-route-accent"
                        value={accent}
                        checked={accentChoice === accent}
                        disabled={busy}
                        onChange={() => {
                          setAccentChoice(accent);
                          setSaveFailure(null);
                          setNotice(null);
                        }}
                      />
                      <span>{accent} · {ACCENT_LABEL[accent]}</span>
                    </label>
                  ))}
                </fieldset>
              ) : (
                <p className="nl-muted" data-nl-route-readonly="true">
                  历史版本只读：修订与发布都针对最新版本进行。
                </p>
              )}

              {accentChanged && accentBefore !== null ? (
                <section aria-label="修订影响" data-nl-route-impact="true">
                  <h4>修订影响</h4>
                  <p>应用于已选图解的重点元素。</p>
                  <dl>
                    <dt>重点色（选择前）</dt>
                    <dd data-nl-route-accent-before={accentBefore}>
                      <span className="nl-route-swatch" data-accent={accentBefore} aria-hidden="true" />
                      {accentBefore} · {ACCENT_LABEL[accentBefore]}
                    </dd>
                    <dt>重点色（选择后）</dt>
                    <dd data-nl-route-accent-after={accentChoice!}>
                      <span className="nl-route-swatch" data-accent={accentChoice!} aria-hidden="true" />
                      {accentChoice} · {ACCENT_LABEL[accentChoice!]}
                    </dd>
                  </dl>
                  <p className="nl-muted">
                    保存后会新增一个草稿版本，版本号与新摘要由 Host 决定；这里不预先生成摘要，也不会先发布。
                  </p>
                </section>
              ) : null}

              <div className="nl-route-actions">
                <button
                  type="button"
                  className="nl-primary"
                  disabled={busy || !isLatest || !accentChanged}
                  onClick={() => void save()}
                >
                  {saving ? "正在保存修订…" : "保存修订"}
                </button>
                <button
                  type="button"
                  disabled={busy || !isLatest || viewing.published}
                  onClick={() => void publish()}
                >
                  {publishing ? "正在发布所示快照…" : "发布所示快照"}
                </button>
              </div>
              {isLatest ? null : (
                <p className="nl-muted">当前查看的是历史版本：回到最新版本后才能保存修订或发布。</p>
              )}
              {isLatest && !viewing.published && !accentChanged ? (
                <p className="nl-muted">选择与当前不同的重点色后，才能保存修订。</p>
              ) : null}
              {viewing.published ? (
                <p className="nl-muted">所示快照已发布：不需要再次发布。</p>
              ) : null}

              {requestKey === null ? null : (
                <p className="nl-muted" data-nl-route-request-key={requestKey}>
                  本次请求键 {requestKey}：重试会复用同一个键，结果未知时不要换键重发。
                </p>
              )}
              {saveFailure === null ? null : (
                <p role="alert" data-nl-route-save-failure="true">
                  保存修订失败：{saveFailure}。已保留当前显示，可重试。
                  <button type="button" disabled={busy} onClick={() => void save()}>重试保存修订</button>
                </p>
              )}
              {publishFailure === null ? null : (
                <p role="alert" data-nl-route-publish-failure="true">
                  发布失败：{publishFailure}。已保留当前显示，可重试。
                  <button type="button" disabled={busy} onClick={() => void publish()}>重试发布</button>
                </p>
              )}
              {notice === null ? null : (
                <p role="status" aria-live="polite" data-nl-route-notice="true">{notice}</p>
              )}
            </section>
          )}
        </div>
      ) : null}
    </section>
  );
}
