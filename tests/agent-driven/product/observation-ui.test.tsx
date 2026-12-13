// @vitest-environment happy-dom
import { createHash } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type {
  Context,
  HealthRead,
  ReviewPackage,
  ServiceHealth,
  Workflow,
} from "../../../src/contracts/agent-driven-types.js";
import { WorkflowTopBar } from "../../../src/app/observation/WorkflowTopBar.js";
import { CreativeReviewPanel, reviewAdoptionState } from "../../../src/app/observation/CreativeReviewPanel.js";
import { nativeSyncState } from "../../../src/app/observation/content-views.js";
import { PreparedTextView } from "../../../src/app/observation/content-views.js";
import { nativeSyncState as nativeSyncStateFromItsOwnModule } from "../../../src/app/observation/NativeSyncIndicator.js";
import { SystemControlPanel } from "../../../src/app/system/SystemControlPanel.js";
import { AgentWorkbenchClient } from "../../../src/app/agent-workbench-client.js";
import { GatewayApiError, GatewayApiClient, MAX_INLINE_REVIEW_BYTES } from "../../../src/app/m5/GatewayApiClient.js";
import { M5Panel } from "../../../src/app/m5/M5Panel.js";
import { STUDIO_HOST_BRIDGE_SCRIPT } from "../../../src/host/m5/studio-host-bridge.js";
import vm from "node:vm";

/**
 * The DOM is cleaned between the cases.
 *
 * Without it the panels of the earlier cases stay in the document and every query finds
 * two elements, which is how six cases failed for a reason that had nothing to do with
 * the behaviour they were checking.
 */
afterEach(() => {
  cleanup();
});

const WORKFLOW: Workflow = {
  project_id: "project-1",
  workflow_revision: 4,
  nodes: [
    {
      node_id: "sample",
      state: "waiting_user",
      reason: "waiting_for_decision",
      input_refs: [{ id: "in-1", version: 2, sha256: "a".repeat(64) }],
      output_refs: [{ id: "out-1", version: 1, sha256: "b".repeat(64) }],
      job_id: "job-7",
      attempt: 2,
      dependencies: ["definition"],
      allowed_actions: ["clip_prepare"],
    },
    {
      node_id: "first_chapter",
      state: "pending",
      reason: "not_started",
      input_refs: [],
      output_refs: [],
      job_id: null,
      attempt: 0,
      dependencies: ["sample"],
      allowed_actions: ["clip_prepare"],
    },
  ],
  next_actions: ["review_package"],
};

const PACKAGE: ReviewPackage = {
  project_id: "project-1",
  run_id: "run-1",
  plan_version: 1,
  package_id: "package-1",
  version: 1,
  kind: "chapter_pack",
  chapter_id: "chapter-1",
  input_digest: "a".repeat(64),
  output_digest: "b".repeat(64),
  quality_digest: "c".repeat(64),
  parts: [
    { kind: "preview", artifact_ref: { id: "video", version: 1, sha256: "d".repeat(64) }, download_ref: null },
    { kind: "narration", artifact_ref: { id: "audio", version: 1, sha256: "e".repeat(64) }, download_ref: null },
    { kind: "subtitles", artifact_ref: { id: "subs", version: 1, sha256: "f".repeat(64) }, download_ref: null },
  ],
  source_shot_ids: ["shot-1"],
  selection_reason: "章节候选",
  allowed_choices: ["accept", "changes_requested", "reject"],
  impact: null,
  reuse_of_package_id: null,
  review_url: "/workbench/projects/project-1/reviews/package-1",
  state: "pending",
};

const SAMPLED_AT = new Date(1794000000000).toISOString();
const EXPIRES_AT = new Date(1794000015000).toISOString();

function service(overrides: Partial<ServiceHealth>): ServiceHealth {
  return {
    service_id: "media-worker",
    state: "ready",
    ownership: "owned",
    sampled_at: SAMPLED_AT,
    expires_at: EXPIRES_AT,
    reason: "",
    metrics: [],
    ...overrides,
  };
}

describe("the R4 workflow bar", () => {
  it("starts collapsed and shows a stage summary", () => {
    render(<WorkflowTopBar workflow={WORKFLOW} />);
    const toggle = screen.getByRole("button", { name: "工作流" });
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(screen.getByText("等你决定：样片")).toBeTruthy();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("shows the stages horizontally with their creative names", () => {
    render(<WorkflowTopBar workflow={WORKFLOW} />);
    fireEvent.click(screen.getByRole("button", { name: "工作流" }));
    expect(screen.getByRole("button", { name: /工作流/ }).getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByRole("button", { name: /样片/ })).toBeTruthy();
    expect(screen.getByRole("button", { name: /首章/ })).toBeTruthy();
    // The internal identifiers stay in the detail, not in the rail.
    expect(screen.queryByText("first_chapter")).toBeNull();
  });

  it("shows the real attempt, input and output of a node", () => {
    render(<WorkflowTopBar workflow={WORKFLOW} />);
    fireEvent.click(screen.getByRole("button", { name: "工作流" }));
    fireEvent.click(screen.getByRole("button", { name: /样片/ }));
    const dialog = screen.getByRole("dialog");
    expect(dialog.textContent).toContain("内部标识");
    expect(dialog.textContent).toContain("sample");
    expect(dialog.textContent).toContain("2");
    expect(dialog.textContent).toContain("job-7");
    expect(dialog.textContent).toContain("in-1@2");
    expect(dialog.textContent).toContain("out-1@1");
  });

  it("closes the dialog with Escape and returns the focus to the stage", () => {
    render(<WorkflowTopBar workflow={WORKFLOW} />);
    fireEvent.click(screen.getByRole("button", { name: "工作流" }));
    const trigger = screen.getByRole("button", { name: /样片/ });
    fireEvent.click(trigger);
    expect(screen.getByRole("dialog")).toBeTruthy();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });

  it("has no control effect when the dialog is closed", () => {
    const onLocate = vi.fn();
    render(<WorkflowTopBar workflow={WORKFLOW} onLocate={onLocate} />);
    fireEvent.click(screen.getByRole("button", { name: "工作流" }));
    fireEvent.click(screen.getByRole("button", { name: /样片/ }));
    fireEvent.click(screen.getByRole("button", { name: "关闭" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(onLocate).not.toHaveBeenCalled();
  });

  it("says when the connection is broken instead of pretending the state is current", () => {
    render(<WorkflowTopBar workflow={WORKFLOW} connection="disconnected" />);
    expect(screen.getByText("连接中断 · 保留最后已知状态")).toBeTruthy();
    expect(screen.getByText("连接已断开，结果尚未确认。")).toBeTruthy();
  });

  it("surfaces a failed stage even when another stage can run", () => {
    const workflow = { ...WORKFLOW, nodes: WORKFLOW.nodes.map(node =>
      node.node_id === "sample" ? { ...node, state: "failed" as const } : node) };
    const { rerender } = render(<WorkflowTopBar workflow={workflow} connection="connected" />);
    expect(screen.getByText("失败：样片")).toBeTruthy();
    rerender(<WorkflowTopBar workflow={workflow} connection="unknown" />);
    expect(screen.getByText("连接状态未知 · 保留最后已知状态")).toBeTruthy();
    expect(screen.queryByText("失败：样片")).toBeNull();
  });
});

describe("the creative review panel", () => {
  it("separates closing from deciding", () => {
    const onAccept = vi.fn();
    const onClose = vi.fn();
    render(<CreativeReviewPanel package={PACKAGE} onAccept={onAccept} onClose={onClose} />);
    fireEvent.click(screen.getByRole("button", { name: "关闭审阅" }));
    expect(onClose).toHaveBeenCalled();
    expect(onAccept).not.toHaveBeenCalled();
  });

  it("shows the chapter bundle as one package and offers only the allowed choices", () => {
    render(<CreativeReviewPanel package={PACKAGE} onAccept={vi.fn()} onReject={vi.fn()} />);
    expect(screen.getByText("音画字幕同包")).toBeTruthy();
    expect(screen.getByText("画面")).toBeTruthy();
    expect(screen.getByText("旁白")).toBeTruthy();
    expect(screen.getByText("字幕")).toBeTruthy();
    const adopt = screen.getByRole("button", { name: "确认并采用" }) as HTMLButtonElement;
    expect(adopt.disabled).toBe(true);
  });

  it("shows the snapshot scope before asking for an adoption", () => {
    const impact = {
      project_id: "project-1", impact_id: "impact-1", materialization_id: "source-1",
      base_revision: 8, control_revision: 1, selection_version: 1,
      source_digest: "a".repeat(64), plan_sha256: "b".repeat(64),
      target_snapshot_id: "c".repeat(64), state: "active" as const, expires_at: EXPIRES_AT,
      summary: "Adopt the verified native draft into this project",
    };
    render(<CreativeReviewPanel package={{ ...PACKAGE, impact }} />);
    const scope = screen.getByRole("region", { name: "采用影响范围" });
    expect(scope.textContent).toContain("工程 r8");
    expect(scope.textContent).toContain("整条时间线");
    expect(scope.textContent).toContain(impact.target_snapshot_id);
  });

  it("asks the host to open a part instead of playing it itself", () => {
    const onOpenPart = vi.fn();
    render(<CreativeReviewPanel package={PACKAGE} onOpenPart={onOpenPart} />);
    fireEvent.click(screen.getAllByRole("button", { name: "在工作台中查看" })[0] as HTMLElement);
    expect(onOpenPart).toHaveBeenCalled();
    // The panel has no player and no timeline of its own.
    expect(document.querySelector("video")).toBeNull();
    expect(document.querySelector("timeline")).toBeNull();
  });

  it("presents the cover as its own review", () => {
    render(
      <CreativeReviewPanel
        package={{ ...PACKAGE, kind: "cover", chapter_id: null, parts: [PACKAGE.parts[0]!] }}
        onAccept={vi.fn()}
      />,
    );
    expect(screen.getByText("独立封面")).toBeTruthy();
    expect(screen.getByText("封面内容")).toBeTruthy();
  });
});

it("cancels an oversized movie before allocating the inline body", async () => {
  const cancel = vi.fn().mockResolvedValue(undefined);
  const read = vi.fn();
  const fetch = vi.spyOn(globalThis, "fetch").mockResolvedValue({
    ok: true, headers: new Headers({ "Content-Length": "771780177" }),
    body: { cancel }, arrayBuffer: read,
  } as unknown as Response);
  try {
    const gateway = new GatewayApiClient("http://127.0.0.1:10888");
    await expect(gateway.reviewMedia("long-movie", undefined, MAX_INLINE_REVIEW_BYTES))
      .rejects.toMatchObject({ code: "INLINE_MEDIA_LIMIT" });
    expect(cancel).toHaveBeenCalledOnce();
    expect(read).not.toHaveBeenCalled();
  } finally {
    fetch.mockRestore();
  }
});

describe("the system control panel", () => {
  const health: HealthRead = {
    services: [
      service({}),
      service({ service_id: "shared-comfy", ownership: "shared" }),
    ],
    sample_interval_ms: 5000,
    stale_after_ms: 15000,
  };

  it("renders a non-modal aside without a backdrop", () => {
    const { container } = render(
      <SystemControlPanel health={health} nowMs={1794000000000} open onClose={vi.fn()} />,
    );
    expect(container.querySelector(".nl-dialog-backdrop")).toBeNull();
    expect(screen.getByRole("complementary", { name: /系统控制/ })).toBeTruthy();
  });

  it("closes on Escape without taking the focus when it opens", () => {
    const onClose = vi.fn();
    render(
      <SystemControlPanel health={health} nowMs={1794000000000} open onClose={onClose} />,
    );
    fireEvent.keyDown(document, { key: "Escape" });
    expect(onClose).toHaveBeenCalled();
  });

  it("shows a stale sample as unknown", () => {
    render(
      <SystemControlPanel health={health} nowMs={1794000000000 + 60000} open onClose={vi.fn()} />,
    );
    expect(screen.getAllByText(/未知/).length).toBeGreaterThan(0);
  });

  it("shows a sample from the future or an unreadable one as unknown", () => {
    render(
      <SystemControlPanel
        health={{
          ...health,
          services: [
            service({ sampled_at: new Date(1794000000000 + 60000).toISOString() }),
            service({ service_id: "broken", sampled_at: "not-a-date" }),
          ],
        }}
        nowMs={1794000000000}
        open
        onClose={vi.fn()}
      />,
    );
    expect(screen.getAllByText(/未知/).length).toBeGreaterThan(0);
  });

  it("tells the truth about a metric that has no value", () => {
    render(
      <SystemControlPanel
        health={{
          ...health,
          services: [
            service({
              metrics: [
                {
                  value: null,
                  unit: "bytes",
                  source: "unavailable",
                  observed_at: SAMPLED_AT,
                },
              ],
            }),
          ],
        }}
        nowMs={1794000000000}
        open
        onClose={vi.fn()}
      />,
    );
    expect(screen.getByText("未知（未采集）")).toBeTruthy();
  });

  it("offers no control for a shared service and no model mutation at all", () => {
    render(
      <SystemControlPanel
        health={health}
        nowMs={1794000000000}
        open
        onClose={vi.fn()}
        actions={{ onCheckService: vi.fn(), onCheckDependencies: vi.fn() }}
      />,
    );
    const buttons = screen.getAllByRole("button").map((button) => button.textContent);
    expect(buttons).not.toContain("按需加载");
    expect(buttons).not.toContain("预热");
    expect(buttons).not.toContain("卸载");
    expect(buttons.filter((label) => label === "读取最新状态")).toHaveLength(1);
  });

  it("separates a verified model configuration from its load state and connection loss", () => {
    const observed = { ...health, services: [
      service({ service_id: "video-production", state: "degraded" }),
      service({ service_id: "model-cosyvoice3", state: "ready", ownership: "shared",
        reason: "configuration_verified:cosyvoice3-0.5b" }),
    ] };
    const retry = vi.fn();
    const { rerender } = render(<SystemControlPanel health={observed} nowMs={1794000000000} open onLocateRetry={retry} />);
    expect(screen.getByText(/配置已验证.*装载状态未上报/)).toBeTruthy();
    expect(screen.getByText(/本机视频制作异常/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "前往重试当前制作" }));
    expect(retry).toHaveBeenCalledOnce();
    rerender(<SystemControlPanel health={observed} nowMs={1794000000000} open observationUnavailable />);
    expect(screen.getByText(/配置未确认.*装载状态未上报/)).toBeTruthy();
    expect(screen.getByText("当前依赖状态尚未确认。")).toBeTruthy();
  });
});

describe("the native sync indicator", () => {
  const base: Context = {
    project_id: "project-1",
    origin: "created",
    project_revision: 3,
    control_revision: 1,
    snapshot_id: "snapshot-3",
    source_digest: "a".repeat(64),
    workflow_revision: 2,
    selection_version: 1,
    current_selection: null,
    active_jobs: [],
    artifacts: [],
    capabilities: [],
    next_actions: [],
    active_run: null,
    native_ack: null,
    native_sync: "pending",
  };

  const ack = {
    project_id: "project-1",
    bridge_session_id: "session-1",
    instance_generation: 1,
    loaded_project_revision: 3,
    loaded_snapshot_id: "snapshot-3",
    source_digest: "a".repeat(64),
    selection_version: 1,
    observed_at: new Date(1794000000000).toISOString(),
  };

  it("does not claim the editor is loaded before the acknowledgement arrives", () => {
    expect(nativeSyncState(base).state).toBe("pending");
  });

  it("does not claim the editor is loaded when the acknowledgement is from another revision", () => {
    const state = nativeSyncState({
      ...base,
      native_sync: "loaded",
      native_ack: { ...ack, loaded_project_revision: 2 },
    });
    expect(state.state).toBe("unknown");
  });

  it("does not claim the editor is loaded when the selection does not match", () => {
    const state = nativeSyncState({
      ...base,
      native_sync: "loaded",
      native_ack: { ...ack, selection_version: 9 },
    });
    expect(state.state).toBe("unknown");
  });

  it("does not claim the editor is loaded when the caller only says so", () => {
    const state = nativeSyncState({ ...base, native_sync: "loaded", native_ack: null });
    expect(state.state).toBe("unknown");
  });

  it("rejects another project's acknowledgement with otherwise matching values", () => {
    expect(nativeSyncState({ ...base, native_sync: "loaded", native_ack: { ...ack, project_id: "other-project" } }).state).toBe("unknown");
  });

  it("claims the editor is loaded only when the acknowledgement matches", () => {
    const state = nativeSyncState({ ...base, native_sync: "loaded", native_ack: ack });
    expect(state.state).toBe("loaded");
  });
});

describe("the review panel's fact separation", () => {
  const decision = {
    decision_id: "decision-1",
    project_id: "project-1",
    run_id: "run-1",
    package_id: "package-1",
    package_version: 1,
    input_digest: PACKAGE.input_digest,
    output_digest: PACKAGE.output_digest,
    quality_digest: PACKAGE.quality_digest,
    choice: "accept_and_adopt" as const,
    principal_id: "operator",
    channel: "trusted_ui" as const,
    recorded_at: "2026-11-11T00:00:00.000Z",
    approval: null,
  };

  it("shows a recorded decision as a decision, and never as an adoption", () => {
    render(<CreativeReviewPanel package={PACKAGE} decision={decision} />);
    expect(screen.getByText(/决定已登记/)).toBeTruthy();
    expect(screen.getByText(/决定已登记/).textContent).toContain("decision-1");
    expect(document.body.textContent).not.toContain("已采用");
  });

  it("keeps the adoption pending when the decision asked for it", () => {
    render(
      <CreativeReviewPanel
        package={PACKAGE}
        decision={decision}
        adoption={{ state: "requested", reason: "决定已登记；实际提交与原生确认尚未取得。" }}
      />,
    );
    expect(screen.getByText(/采用待完成/)).toBeTruthy();
    expect(document.body.textContent).not.toContain("已采用");
  });

  it("shows the real lineage when the package reuses an earlier one", () => {
    render(<CreativeReviewPanel package={{ ...PACKAGE, reuse_of_package_id: "package-0" }} />);
    const lineage = document.querySelector("[data-nl-review-reuse='package-0']");
    expect(lineage).not.toBeNull();
    expect(lineage!.textContent).toContain("package-0");
  });

  it("follows a download only when it is this instance's own controlled reference", () => {
    const withDownload = {
      ...PACKAGE,
      parts: [{ ...PACKAGE.parts[0]!, download_ref: "object-1" }],
    };
    const { unmount } = render(
      <CreativeReviewPanel package={withDownload} controlledMediaBase="/narralens/api/ui/review-media/" />,
    );
    const link = screen.getByRole("link", { name: "下载" }) as HTMLAnchorElement;
    expect(link.getAttribute("href")).toBe("/narralens/api/ui/review-media/object-1");
    unmount();

    render(<CreativeReviewPanel package={withDownload} />);
    expect(screen.queryByRole("link", { name: "下载" })).toBeNull();
    expect(screen.getByText(/不是本实例的受控引用/)).toBeTruthy();
  });

  it("never turns an address into a reference by taking its tail", () => {
    const withForeignRef = {
      ...PACKAGE,
      parts: [{ ...PACKAGE.parts[0]!, download_ref: "https://elsewhere.example/object-1" }],
    };
    render(
      <CreativeReviewPanel package={withForeignRef} controlledMediaBase="/narralens/api/ui/review-media/" />,
    );
    expect(screen.queryByRole("link", { name: "下载" })).toBeNull();
    expect(screen.getByText(/不是本实例的受控引用/)).toBeTruthy();
  });

  it("disables the decisions while one is in flight", () => {
    render(<CreativeReviewPanel package={PACKAGE} busy onAccept={vi.fn()} onReject={vi.fn()} />);
    expect((screen.getByRole("button", { name: "接受" }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole("button", { name: "拒绝" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("disables the decisions when the package is no longer the current one", () => {
    render(<CreativeReviewPanel package={PACKAGE} stale onAccept={vi.fn()} onReject={vi.fn()} />);
    expect((screen.getByRole("button", { name: "接受" }) as HTMLButtonElement).disabled).toBe(true);
    expect(document.querySelector("[data-nl-review-stale='true']")).not.toBeNull();
  });

  it("disables the decisions of a package the Host has already decided", () => {
    render(
      <CreativeReviewPanel
        package={{ ...PACKAGE, state: "accepted" }}
        onAccept={vi.fn()}
        onReject={vi.fn()}
      />,
    );
    expect((screen.getByRole("button", { name: "接受" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("shows the five parts of one package together", () => {
    render(
      <CreativeReviewPanel
        package={{
          ...PACKAGE,
          parts: [
            PACKAGE.parts[0]!,
            PACKAGE.parts[1]!,
            PACKAGE.parts[2]!,
            { kind: "shot_summary", artifact_ref: { id: "shots", version: 1, sha256: "d".repeat(64) }, download_ref: null },
            { kind: "rights_quality", artifact_ref: { id: "rights", version: 1, sha256: "e".repeat(64) }, download_ref: null },
          ],
        }}
      />,
    );
    for (const label of ["画面", "旁白", "字幕", "镜头摘要", "来源与质量"]) {
      expect(screen.getByText(label)).toBeTruthy();
    }
  });

  it("calls the prepared content a preparation, never a delivery", () => {
    render(<CreativeReviewPanel package={PACKAGE} />);
    expect(screen.getByText(/准备内容，尚未采用/)).toBeTruthy();
  });
});

describe("the native sync indicator module", () => {
  it("has one implementation, reachable from both paths", () => {
    expect(nativeSyncStateFromItsOwnModule).toBe(nativeSyncState);
    expect(nativeSyncStateFromItsOwnModule(null).state).toBe("unknown");
  });
});

describe("a prepared text product", () => {
  it("shows a subtitle track as text and never as markup", () => {
    render(<PreparedTextView contentType="text/vtt" text={"WEBVTT\n\n00:00.000 --> 00:01.000\n你好"} />);
    const pre = document.querySelector("[data-nl-prepared-text='text']");
    expect(pre).not.toBeNull();
    expect(pre!.textContent).toContain("WEBVTT");
    // No media element and no injected markup.
    expect(document.querySelector("video")).toBeNull();
    expect(document.querySelector("script")).toBeNull();
  });

  it("refuses a product that claims to be HTML", () => {
    render(<PreparedTextView contentType="text/html" text="<script>alert(1)</script>" />);
    expect(document.querySelector("[data-nl-prepared-text='refused']")).not.toBeNull();
    expect(document.body.innerHTML).not.toContain("<script>");
  });

  it("shows a JSON product as formatted text", () => {
    render(<PreparedTextView contentType="application/json" text='{"a":1}' />);
    expect(document.querySelector("[data-nl-prepared-text='json']")!.textContent).toContain('"a": 1');
  });
});

/* -------------------------------------------------------------------------------------- */
/* The M5 panel, mounted: the observation and the one prepared-preview slot                    */
/* -------------------------------------------------------------------------------------- */

const MEDIA_BYTES = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]);
const MEDIA_SHA = createHash("sha256").update(Buffer.from(MEDIA_BYTES)).digest("hex");

const MEDIA_PART = {
  kind: "preview" as const,
  artifact_ref: { id: "video", version: 1, sha256: "d".repeat(64) },
  download_ref: "object-video",
};

const MEDIA_PACKAGE: ReviewPackage = {
  ...PACKAGE,
  parts: [
    MEDIA_PART,
    { kind: "narration", artifact_ref: { id: "audio", version: 1, sha256: "e".repeat(64) }, download_ref: null },
    { kind: "subtitles", artifact_ref: { id: "subs", version: 1, sha256: "f".repeat(64) }, download_ref: null },
    { kind: "shot_summary", artifact_ref: { id: "shots", version: 1, sha256: "1".repeat(64) }, download_ref: null },
    { kind: "rights_quality", artifact_ref: { id: "rights", version: 1, sha256: "2".repeat(64) }, download_ref: null },
  ],
};

const DESCRIPTOR = {
  format: "narralens.review-media-descriptor@1",
  project_id: "project-1",
  run_id: "run-1",
  package_id: "package-1",
  package_version: 1,
  package_digest: "6".repeat(64),
  part: MEDIA_PART,
  receipt_digest: "7".repeat(64),
  object_id: "object-video",
  content_type: "video/mp4",
  bytes: MEDIA_BYTES.byteLength,
  sha256: MEDIA_SHA,
  timeline: { fps: { num: 30, den: 1 }, frame_count: 900 },
  media_facts: { kind: "video", fps: { num: 30, den: 1 }, frame_count: 900 },
};

const PROJECTION = {
  format: "narralens.created-workbench@1.0",
  project_id: "project-1",
  source_project_id: null,
  migration_id: null,
  origin: "created",
  native_sync: "unknown",
  revision: 3,
  control_revision: 1,
  source_digest: "a".repeat(64),
  active_snapshot_id: "b".repeat(64),
  fps: { num: 30, den: 1 },
  frame_count: 900,
  engine: "openfilm",
  engine_upstream_sha: "c".repeat(40),
  tracks: [{ track_id: "track-1", index: 0, clip_ids: ["clip-1"] }],
  clips: [{
    clip_id: "clip-1", track_id: "track-1", kind: "page", start_frame: 0,
    end_frame_exclusive: 900, source_shot_id: "shot-1", source_label: "第一页",
  }],
  history: [],
  active_locks: [],
  capabilities: [],
  preview: null,
  narration: "unknown",
};

const RUN = {
  project_id: "project-1",
  run_id: "run-1",
  plan_version: 1,
  workflow: {
    template_id: "local-short-film",
    template_version: 1,
    execution_digest: "b70615d5ad4246caac7d0e770022429de5826831b222447e4be7637e4a07ca32",
    stage_ids: ["definition", "sample", "first_chapter", "chapters", "cover", "delivery"],
    capability_ids: ["clip.prepare", "snapshot.render", "qc.inspect", "delivery.package"],
    status: "published",
    composition: "fixed_a",
  },
  scope: {
    project_id: "project-1",
    run_id: "run-1",
    plan_version: 1,
    template_id: "local-short-film",
    template_version: 1,
    execution_digest: "b70615d5ad4246caac7d0e770022429de5826831b222447e4be7637e4a07ca32",
    input_digest: "e".repeat(64),
    content_type: "short_film",
    style_ref: { id: "style-1", version: 1, sha256: "f".repeat(64) },
    capability_fingerprint: "1".repeat(64),
    allowed_actions: ["clip.prepare"],
    allow_paid: false,
    allow_external_write: false,
    allow_runtime_mutation: false,
  },
  scope_digest: "2".repeat(64),
  authorization: null,
  state: "running",
  gates: [
    {
      gate_id: "gate-sample",
      kind: "sample",
      state: "accepted",
      chapter_id: null,
      review_package_id: "package-old",
      decision_id: "decision-old",
      input_digest: "3".repeat(64),
      output_digest: "4".repeat(64),
      reuse_of_gate_id: null,
      reason: "已决定的历史阶段",
    },
    {
      gate_id: "gate-chapter",
      kind: "chapter_pack",
      state: "pending",
      chapter_id: "chapter-1",
      review_package_id: "package-1",
      decision_id: null,
      input_digest: "5".repeat(64),
      output_digest: null,
      reuse_of_gate_id: null,
      reason: "等待操作者决定",
    },
  ],
  checkpoint_id: null,
  observed_at: "2026-11-11T00:00:00.000Z",
  next_actions: [],
};

/** A real personal-short-film run whose step failed: the Host says it may be retried. */
const PERSONAL_FAILED_RUN = {
  ...RUN,
  workflow: {
    template_id: "personal-short-film",
    template_version: 1,
    execution_digest: "4359ab2f62a1fec87610dc02c9b13feb8177333f7638ad3e232339e80930311f",
    stage_ids: ["definition", "sample", "delivery"],
    capability_ids: ["clip.prepare", "snapshot.render", "qc.inspect", "delivery.package"],
    status: "published",
    composition: "fixed_personal_v1",
  },
  scope: {
    ...RUN.scope,
    template_id: "personal-short-film",
    execution_digest: "4359ab2f62a1fec87610dc02c9b13feb8177333f7638ad3e232339e80930311f",
    allowed_actions: ["clip.prepare", "snapshot.render"],
  },
  state: "failed",
  gates: [],
  next_actions: ["retry_failed_step"],
};

const CONTEXT_WITH_RUN: Context = {
  project_id: "project-1",
  origin: "created",
  project_revision: 3,
  control_revision: 1,
  snapshot_id: "snapshot-3",
  source_digest: "9".repeat(64),
  workflow_revision: 4,
  selection_version: 2,
  current_selection: null,
  active_jobs: [],
  // The Host publishes the review package as an artifact, and the artifact's own
  // `sha256` is the canonical digest of the package document: this is what the
  // descriptor's `package_digest` is compared with.
  artifacts: [{ id: "package-1", version: 1, sha256: DESCRIPTOR.package_digest }],
  capabilities: [],
  next_actions: ["review_package"],
  active_run: RUN as never,
  native_ack: null,
  native_sync: "unknown",
};

const LISTING = {
  format: "narralens.local-source-files@1",
  project_id: "project-1",
  items: [{
    candidate_id: "cand-1",
    display_name: "麦克风录音 A",
    kind: "audio",
    bytes: 2048,
    expires_at: "2026-11-11T12:15:00.000Z",
  }],
  cursor_next: null,
};

const INVENTORY = {
  format: "narralens.asset-inventory@1",
  project_id: "project-1",
  items: [],
  cursor_next: null,
};

const DEFAULT_ANSWERS: Record<string, unknown> = {
  "agent.v1/workflow.read": WORKFLOW,
  "agent.v1/context.read": CONTEXT_WITH_RUN,
  "agent.v1/health.read": { services: [], sample_interval_ms: 5000, stale_after_ms: 15000 },
  "agent.v1/review.read": MEDIA_PACKAGE,
  "local-assets.v1/local-source-files.read": LISTING,
  "local-assets.v1/local-assets.read.ui": INVENTORY,
  "workbench.v1/review.part.describe": DESCRIPTOR,
};

interface GatewayStub {
  workbench: (projectId?: string) => Promise<unknown>;
  inventory: () => Promise<unknown>;
  reviewMedia: (ref: string, signal?: AbortSignal) => Promise<unknown>;
  uiCall: (surface: string, operation: string, input: unknown, signal?: AbortSignal) => Promise<unknown>;
}

function gatewayStub(overrides: Partial<GatewayStub> = {}): GatewayApiClient {
  const stub: GatewayStub = {
    workbench: async () => PROJECTION,
    inventory: async () => ({ assets: [] }),
    reviewMedia: async () => ({
      bytes: MEDIA_BYTES, etag: `"${MEDIA_SHA}"`, contentType: "video/mp4",
    }),
    uiCall: async (surface, operation) => {
      const key = `${surface}/${operation}`;
      const answer = DEFAULT_ANSWERS[key];
      if (answer === undefined) {
        throw new GatewayApiError(503, "CAPABILITY_UNAVAILABLE", "该能力当前不可用，未伪造可用。");
      }
      return answer;
    },
    ...overrides,
  };
  return stub as unknown as GatewayApiClient;
}

/** The Studio's own report of where it is. */
function reportNative(clipId: string, seconds: number): void {
  fireEvent(window, new CustomEvent("narralens:studio-selection", {
    detail: { refs: [{ kind: "clip", id: clipId }], time: seconds, range: { start: seconds, end: seconds + 1 } },
  }));
}

const studioCommands: unknown[] = [];

beforeEach(() => {
  studioCommands.length = 0;
  (window as unknown as { narralensStudio?: unknown }).narralensStudio = {
    command: (command: unknown) => { studioCommands.push(command); },
  };
  window.location.hash = "#/refine/project-1";
});

afterEach(() => {
  delete (window as unknown as { narralensStudio?: unknown }).narralensStudio;
});

function mountPanel(client: GatewayApiClient = gatewayStub()) {
  return render(<M5Panel client={client} targetProjectId="project-1" />);
}

describe("the M5 panel, mounted", () => {
  it("does not suppress a new target read while the previous target bootstrap is pending", async () => {
    let finishA: ((value: unknown) => void) | undefined;
    let finishB: ((value: unknown) => void) | undefined;
    const workbench = vi.fn().mockImplementationOnce(() => new Promise(resolve => { finishA = resolve; }))
      .mockImplementationOnce(() => new Promise(resolve => { finishB = resolve; }));
    const client = gatewayStub({workbench});const view = mountPanel(client);
    await waitFor(() => expect(workbench).toHaveBeenCalledWith("project-1"));
    view.rerender(<M5Panel client={client} targetProjectId="project-2" />);
    await waitFor(() => expect(workbench).toHaveBeenCalledWith("project-2"));
    await act(async () => { finishA!(PROJECTION);finishB!({...PROJECTION,project_id:"project-2"}); });
  });

  it("recovers the review panel after a failed bootstrap using only an explicit workbench read", async () => {
    let finish: ((value: unknown) => void) | undefined;
    const workbench = vi.fn().mockRejectedValueOnce(new GatewayApiError(503, "CAPABILITY_UNAVAILABLE", "读取暂不可用。"))
      .mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    const uiCall = vi.fn(async (surface: string, operation: string) => DEFAULT_ANSWERS[`${surface}/${operation}`]);
    mountPanel(gatewayStub({workbench, uiCall}));
    const retry = await screen.findByRole("button", {name: "重新读取工作台"});
    expect(workbench).toHaveBeenCalledTimes(1);
    expect(document.querySelector("[data-narralens-panel='blocked']")).not.toBeNull();
    fireEvent.click(retry);
    await waitFor(() => expect(workbench).toHaveBeenCalledTimes(2));
    expect((retry as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(retry);expect(workbench).toHaveBeenCalledTimes(2);
    await act(async () => { finish!(PROJECTION); });
    await waitFor(() => expect(document.querySelector("[data-nl-review-package]")).not.toBeNull());
    expect(document.querySelector("[data-narralens-panel='blocked']")).toBeNull();
    expect(uiCall.mock.calls.every(([, op]) => op.endsWith(".read") || op.endsWith(".read.ui") || op === "local-source-files.read")).toBe(true);
  });

  it("shows the workflow only after a read has really answered, and says when it failed", async () => {
    const failing = gatewayStub({
      uiCall: async () => { throw new GatewayApiError(503, "CAPABILITY_UNAVAILABLE", "观察入口未就绪。"); },
    });
    mountPanel(failing);
    await waitFor(() => {
      expect(document.querySelector("[data-nl-observation='unavailable']")).not.toBeNull();
    });
    // No workflow bar, no "connected" claim: the read never answered.
    expect(screen.queryByLabelText("当前工作流")).toBeNull();
  });

  it("shows the workflow with the time it was observed", async () => {
    mountPanel();
    await waitFor(() => { expect(document.querySelector(".nl-topbar")).not.toBeNull(); });
    expect(screen.getByText(/最近观察：/)).toBeTruthy();
  });

  it("does not let a late answer of the previous scope land on the new one", async () => {
    let resolveOld: ((value: unknown) => void) | null = null;
    const client = gatewayStub({
      uiCall: async (surface, operation, input) => {
        const project = (input as { project_id?: string } | null)?.project_id;
        if (operation === "workflow.read" && project === "project-1") {
          return await new Promise((resolve) => { resolveOld = resolve; });
        }
        if (operation === "workflow.read") {
          throw new GatewayApiError(503, "CAPABILITY_UNAVAILABLE", "另一个工程的观察不可用。");
        }
        throw new GatewayApiError(503, "CAPABILITY_UNAVAILABLE", "观察入口未就绪。");
      },
    });
    const view = mountPanel(client);
    await act(async () => { await Promise.resolve(); });
    view.rerender(<M5Panel client={client} targetProjectId="project-2" />);
    await waitFor(() => {
      expect(document.querySelector("[data-nl-observation='unavailable']")).not.toBeNull();
    });
    // The old scope's answer arrives late: it must not be shown.
    await act(async () => {
      resolveOld?.(WORKFLOW);
      await Promise.resolve();
    });
    expect(document.querySelector(".nl-topbar")).toBeNull();
    expect(document.querySelector("[data-nl-observation='unavailable']")).not.toBeNull();
  });

  it("refuses to preview a part before the native timeline has been observed", async () => {
    mountPanel();
    const open = (await screen.findAllByRole("button", { name: "在工作台中查看" }))[0]!;
    fireEvent.click(open);
    expect(await screen.findByText(/尚未观测到原生时间线的位置/)).toBeTruthy();
    expect(studioCommands).toHaveLength(0);
  });

  it("stops the editor at the observed frame with the upstream's own seek, and shows the media", async () => {
    mountPanel();
    const open = (await screen.findAllByRole("button", { name: "在工作台中查看" }))[0]!;
    reportNative("clip-1", 12.5);
    fireEvent.click(open);
    await waitFor(() => {
      expect(document.querySelector("[data-nl-prepared-preview='preview']")).not.toBeNull();
    });
    // The upstream has no pause command: its seek pauses, and that is what is used.
    expect(studioCommands).toContainEqual({ type: "seek", time: 12.5 });
    // The element carries no browser transport: it would run a second clock.
    expect(document.querySelector("[data-nl-prepared-preview='preview'] video")!.hasAttribute("controls")).toBe(false);
  });

  it("keeps the preview when the editor reports the same place, and stops it when it really moves", async () => {
    mountPanel();
    const open = (await screen.findAllByRole("button", { name: "在工作台中查看" }))[0]!;
    reportNative("clip-1", 12.5);
    fireEvent.click(open);
    await waitFor(() => {
      expect(document.querySelector("[data-nl-prepared-preview='preview']")).not.toBeNull();
    });
    // A periodic report of the same value is not a user action.
    reportNative("clip-1", 12.5);
    expect(document.querySelector("[data-nl-prepared-preview='preview']")).not.toBeNull();
    // A seek inside the *same* clip is a real move: the preview stops.
    reportNative("clip-1", 20);
    await waitFor(() => {
      expect(document.querySelector("[data-nl-prepared-preview='preview']")).toBeNull();
    });
    expect(screen.getByText(/原生时间线已经移动/)).toBeTruthy();
  });

  it("never reopens the preview from an answer that arrives after the preview was left", async () => {
    let resolveDescribe: ((value: unknown) => void) | null = null;
    const client = gatewayStub({
      uiCall: async (surface, operation) => {
        const key = `${surface}/${operation}`;
        if (key === "workbench.v1/review.part.describe") {
          return await new Promise((resolve) => { resolveDescribe = resolve; });
        }
        const answer = DEFAULT_ANSWERS[key];
        if (answer === undefined) {
          throw new GatewayApiError(503, "CAPABILITY_UNAVAILABLE", "该能力当前不可用，未伪造可用。");
        }
        return answer;
      },
    });
    mountPanel(client);
    const open = (await screen.findAllByRole("button", { name: "在工作台中查看" }))[0]!;
    reportNative("clip-1", 12.5);
    fireEvent.click(open);
    // The editor really moves while the description is still on its way.
    reportNative("clip-1", 30);
    await act(async () => {
      resolveDescribe?.(DESCRIPTOR);
      await Promise.resolve();
    });
    expect(document.querySelector("[data-nl-prepared-preview='preview']")).toBeNull();
  });

  it("releases the object URL when the preview is left and when the panel goes away", async () => {
    const revoke = vi.spyOn(URL, "revokeObjectURL");
    const view = mountPanel();
    const open = (await screen.findAllByRole("button", { name: "在工作台中查看" }))[0]!;
    reportNative("clip-1", 12.5);
    fireEvent.click(open);
    await waitFor(() => {
      expect(document.querySelector("[data-nl-prepared-preview='preview']")).not.toBeNull();
    });
    revoke.mockClear();
    fireEvent.click(screen.getByRole("button", { name: "退出预览" }));
    expect(revoke).toHaveBeenCalled();
    expect(document.querySelector("[data-nl-prepared-preview='preview']")).toBeNull();
    view.unmount();
    revoke.mockRestore();
  });

  it("takes the package of the current pending gate, not of the first gate that has one", async () => {
    let asked: string | null = null;
    const client = gatewayStub({
      uiCall: async (surface, operation, input) => {
        const key = `${surface}/${operation}`;
        if (key === "agent.v1/review.read") {
          asked = (input as { package_id: string }).package_id;
          return MEDIA_PACKAGE;
        }
        const answer = DEFAULT_ANSWERS[key];
        if (answer === undefined) {
          throw new GatewayApiError(503, "CAPABILITY_UNAVAILABLE", "该能力当前不可用，未伪造可用。");
        }
        return answer;
      },
    });
    mountPanel(client);
    await screen.findAllByRole("button", { name: "在工作台中查看" });
    expect(asked).toBe("package-1");
  });
});

/* -------------------------------------------------------------------------------------- */
/* Round two: the preview really plays, the fences hold, and the media facts are checked      */
/* -------------------------------------------------------------------------------------- */

const RUN_2 = {
  ...RUN,
  run_id: "run-2",
  gates: [{
    ...RUN.gates[1]!,
    gate_id: "gate-chapter-2",
    review_package_id: "package-2",
  }],
};

const PACKAGE_2: ReviewPackage = { ...MEDIA_PACKAGE, run_id: "run-2", package_id: "package-2" };
const PACKAGE_VERSION_2: ReviewPackage = { ...MEDIA_PACKAGE, version: 2 };

const CONTEXT_RUN_2: Context = {
  ...CONTEXT_WITH_RUN,
  workflow_revision: 5,
  artifacts: [{ id: "package-2", version: 1, sha256: DESCRIPTOR.package_digest }],
  active_run: RUN_2 as never,
};

const CONTEXT_WITHOUT_ARTIFACTS: Context = { ...CONTEXT_WITH_RUN, artifacts: [] };

/** Flush the pending promise chain without waiting for a timer. */
async function flush(times = 12): Promise<void> {
  for (let index = 0; index < times; index += 1) {
    await act(async () => { await Promise.resolve(); });
  }
}

/** The panel, with a descriptor of the test's own choosing. */
function mountWithDescriptor(descriptor: unknown, context: Context = CONTEXT_WITH_RUN) {
  const client = gatewayStub({
    uiCall: async (surface, operation) => {
      const key = `${surface}/${operation}`;
      if (key === "workbench.v1/review.part.describe") return descriptor;
      if (key === "agent.v1/context.read") return context;
      const answer = DEFAULT_ANSWERS[key];
      if (answer === undefined) {
        throw new GatewayApiError(503, "CAPABILITY_UNAVAILABLE", "该能力当前不可用，未伪造可用。");
      }
      return answer;
    },
  });
  return mountPanel(client);
}

/** The package that is on screen right now. */
function shownPackage(): { readonly id: string | null; readonly version: string | null } {
  const section = document.querySelector("[data-nl-review-package]");
  return {
    id: section?.getAttribute("data-nl-review-package") ?? null,
    version: section?.getAttribute("data-nl-review-package-version") ?? null,
  };
}

describe("the prepared preview, playing", () => {
  it("plays the media for real and advances the one clock with it", async () => {
    const play = vi.spyOn(window.HTMLMediaElement.prototype, "play");
    try {
      mountPanel();
      const open = (await screen.findAllByRole("button", { name: "在工作台中查看" }))[0]!;
      reportNative("clip-1", 12.5);
      fireEvent.click(open);
      await waitFor(() => {
        expect(document.querySelector("[data-nl-prepared-preview='preview']")).not.toBeNull();
      });
      const element = document.querySelector("[data-nl-prepared-preview='preview'] video") as HTMLVideoElement;
      const before = Number(document.querySelector("[data-playhead]")!.getAttribute("data-playhead"));
      // The editor was stopped at the frame it had really observed, and the one clock
      // is at that same frame.
      expect(before).toBe(375);

      fireEvent.click(screen.getByRole("button", { name: "播放" }));
      // The element really plays: this is where the narration is heard.
      expect(play).toHaveBeenCalled();
      expect(element.paused).toBe(false);

      // And the one clock advances with it.
      await waitFor(() => {
        const after = Number(document.querySelector("[data-playhead]")!.getAttribute("data-playhead"));
        expect(after).toBeGreaterThan(before);
      });

      // The operator stops it again, and the clock keeps the frame it was on.
      const stopped = Number(document.querySelector("[data-playhead]")!.getAttribute("data-playhead"));
      fireEvent.click(screen.getByRole("button", { name: "暂停" }));
      expect(element.paused).toBe(true);
      expect(Number(document.querySelector("[data-playhead]")!.getAttribute("data-playhead"))).toBe(stopped);
    } finally {
      play.mockRestore();
    }
  });

  it("never plays the native editor on its own", async () => {
    mountPanel();
    const open = (await screen.findAllByRole("button", { name: "在工作台中查看" }))[0]!;
    reportNative("clip-1", 12.5);
    fireEvent.click(open);
    await waitFor(() => {
      expect(document.querySelector("[data-nl-prepared-preview='preview']")).not.toBeNull();
    });
    // The only command the editor was given is the seek that pauses it.
    expect(studioCommands).toEqual([{ type: "seek", time: 12.5 }]);
  });

  it("refuses the preview when this page has no native command entry", async () => {
    delete (window as unknown as { narralensStudio?: unknown }).narralensStudio;
    mountPanel();
    const open = (await screen.findAllByRole("button", { name: "在工作台中查看" }))[0]!;
    reportNative("clip-1", 12.5);
    fireEvent.click(open);
    expect(await screen.findByText(/没有原生命令入口/)).toBeTruthy();
    expect(document.querySelector("[data-nl-prepared-preview='preview']")).toBeNull();
  });

  it("abandons a preview that was being read when the operator moved the editor, and never rewinds it", async () => {
    let resolveDescribe: ((value: unknown) => void) | null = null;
    const client = gatewayStub({
      uiCall: async (surface, operation) => {
        const key = `${surface}/${operation}`;
        if (key === "workbench.v1/review.part.describe") {
          return await new Promise((resolve) => { resolveDescribe = resolve; });
        }
        const answer = DEFAULT_ANSWERS[key];
        if (answer === undefined) {
          throw new GatewayApiError(503, "CAPABILITY_UNAVAILABLE", "该能力当前不可用，未伪造可用。");
        }
        return answer;
      },
    });
    mountPanel(client);
    const open = (await screen.findAllByRole("button", { name: "在工作台中查看" }))[0]!;
    reportNative("clip-1", 12.5);
    fireEvent.click(open);
    // The operator moves the editor while the description is still on its way.
    reportNative("clip-1", 30);
    await act(async () => {
      resolveDescribe?.(DESCRIPTOR);
      await Promise.resolve();
    });
    expect(document.querySelector("[data-nl-prepared-preview='preview']")).toBeNull();
    // The editor was not rewound to the position the read began at.
    expect(studioCommands).not.toContainEqual({ type: "seek", time: 12.5 });
  });
});

describe("the review read, fenced", () => {
  it("does not let the late answer of a previous run land on the new run", async () => {
    vi.useFakeTimers();
    try {
      let currentContext: Context = CONTEXT_WITH_RUN;
      let resolveOld: ((value: unknown) => void) | null = null;
      const asked: string[] = [];
      const client = gatewayStub({
        uiCall: async (surface, operation, input) => {
          const key = `${surface}/${operation}`;
          if (key === "agent.v1/context.read") return currentContext;
          if (key === "agent.v1/review.read") {
            const packageId = (input as { package_id: string }).package_id;
            asked.push(packageId);
            if (packageId === "package-1") {
              return await new Promise((resolve) => { resolveOld = resolve; });
            }
            return PACKAGE_2;
          }
          const answer = DEFAULT_ANSWERS[key];
          if (answer === undefined) {
            throw new GatewayApiError(503, "CAPABILITY_UNAVAILABLE", "该能力当前不可用，未伪造可用。");
          }
          return answer;
        },
      });
      mountPanel(client);
      await flush();
      expect(asked).toContain("package-1");

      // The next observation names another run: its package is read.
      currentContext = CONTEXT_RUN_2;
      await act(async () => { await vi.advanceTimersByTimeAsync(5_000); });
      await flush();
      expect(asked).toContain("package-2");
      expect(shownPackage().id).toBe("package-2");

      // The late answer of the previous run arrives: it must not land.
      await act(async () => {
        resolveOld?.(MEDIA_PACKAGE);
        await Promise.resolve();
      });
      await flush();
      expect(shownPackage().id).toBe("package-2");
    } finally {
      vi.useRealTimers();
    }
  });

  it("never starts a second observation while the first one is still on its way", async () => {
    vi.useFakeTimers();
    try {
      let resolveWorkflow: ((value: unknown) => void) | null = null;
      let workflowReads = 0;
      const client = gatewayStub({
        uiCall: async (surface, operation) => {
          const key = `${surface}/${operation}`;
          if (key === "agent.v1/workflow.read") {
            workflowReads += 1;
            if (workflowReads === 1) {
              return await new Promise((resolve) => { resolveWorkflow = resolve; });
            }
            return WORKFLOW;
          }
          const answer = DEFAULT_ANSWERS[key];
          if (answer === undefined) {
            throw new GatewayApiError(503, "CAPABILITY_UNAVAILABLE", "该能力当前不可用，未伪造可用。");
          }
          return answer;
        },
      });
      mountPanel(client);
      await flush();
      expect(workflowReads).toBe(1);
      // Polls that arrive while the first read is on its way do not start a second one.
      await act(async () => { await vi.advanceTimersByTimeAsync(20_000); });
      await flush();
      expect(workflowReads).toBe(1);
      // The first read answers, and the next poll reads again.
      await act(async () => {
        resolveWorkflow?.(WORKFLOW);
        await Promise.resolve();
      });
      await flush();
      await act(async () => { await vi.advanceTimersByTimeAsync(1_500); });
      await flush();
      expect(workflowReads).toBe(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it("reads an updated package of the same id again instead of suppressing it", async () => {
    vi.useFakeTimers();
    try {
      let currentContext: Context = CONTEXT_WITH_RUN;
      const asked: string[] = [];
      const client = gatewayStub({
        uiCall: async (surface, operation, input) => {
          const key = `${surface}/${operation}`;
          if (key === "agent.v1/context.read") return currentContext;
          if (key === "agent.v1/review.read") {
            asked.push((input as { package_id: string }).package_id);
            return asked.length === 1 ? MEDIA_PACKAGE : PACKAGE_VERSION_2;
          }
          const answer = DEFAULT_ANSWERS[key];
          if (answer === undefined) {
            throw new GatewayApiError(503, "CAPABILITY_UNAVAILABLE", "该能力当前不可用，未伪造可用。");
          }
          return answer;
        },
      });
      mountPanel(client);
      await flush();
      expect(asked).toEqual(["package-1"]);
      expect(shownPackage().version).toBe("1");

      // The workflow moved on: the same package was published again.
      currentContext = { ...CONTEXT_WITH_RUN, workflow_revision: 5 };
      await act(async () => { await vi.advanceTimersByTimeAsync(5_000); });
      await flush();
      expect(asked).toEqual(["package-1", "package-1"]);
      expect(shownPackage().version).toBe("2");
    } finally {
      vi.useRealTimers();
    }
  });

  it("does not keep the recorded decision when another run's package arrives", async () => {
    vi.useFakeTimers();
    try {
      let currentContext: Context = CONTEXT_WITH_RUN;
      const client = gatewayStub({
        uiCall: async (surface, operation, input) => {
          const key = `${surface}/${operation}`;
          if (key === "agent.v1/context.read") return currentContext;
          if (key === "agent.v1/review.read") {
            const packageId = (input as { package_id: string }).package_id;
            return packageId === "package-1" ? MEDIA_PACKAGE : PACKAGE_2;
          }
          if (key === "agent.v1/review.decide") {
            return {
              decision_id: "decision-1",
              project_id: "project-1",
              run_id: "run-1",
              package_id: "package-1",
              package_version: 1,
              input_digest: MEDIA_PACKAGE.input_digest,
              output_digest: MEDIA_PACKAGE.output_digest,
              quality_digest: MEDIA_PACKAGE.quality_digest,
              choice: "accept",
              principal_id: "operator",
              channel: "trusted_ui",
              recorded_at: "2026-11-11T00:00:00.000Z",
              approval: null,
            };
          }
          const answer = DEFAULT_ANSWERS[key];
          if (answer === undefined) {
            throw new GatewayApiError(503, "CAPABILITY_UNAVAILABLE", "该能力当前不可用，未伪造可用。");
          }
          return answer;
        },
      });
      mountPanel(client);
      await flush();
      fireEvent.click(screen.getByRole("button", { name: "接受" }));
      await flush();
      expect(document.body.textContent).toContain("决定已登记");

      // The run changes: the decision belonged to the previous run's package.
      currentContext = CONTEXT_RUN_2;
      await act(async () => { await vi.advanceTimersByTimeAsync(5_000); });
      await flush();
      expect(shownPackage().id).toBe("package-2");
      expect(document.body.textContent).not.toContain("决定已登记");
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("the prepared media, checked", () => {
  it("refuses a descriptor whose time base is not the clock's", async () => {
    mountWithDescriptor({
      ...DESCRIPTOR,
      timeline: { fps: { num: 25, den: 1 }, frame_count: 900 },
      media_facts: { kind: "video", fps: { num: 25, den: 1 }, frame_count: 900 },
    });
    const open = (await screen.findAllByRole("button", { name: "在工作台中查看" }))[0]!;
    reportNative("clip-1", 12.5);
    fireEvent.click(open);
    expect(await screen.findByText(/时间基帧率/)).toBeTruthy();
    expect(document.querySelector("[data-nl-prepared-preview='preview']")).toBeNull();
  });

  it("refuses a part whose media facts are of another kind", async () => {
    mountWithDescriptor({
      ...DESCRIPTOR,
      content_type: "audio/wav",
      media_facts: { kind: "audio", sample_rate: 48000, sample_count: 48000, channels: 1 },
    });
    const open = (await screen.findAllByRole("button", { name: "在工作台中查看" }))[0]!;
    reportNative("clip-1", 12.5);
    fireEvent.click(open);
    expect(await screen.findByText(/媒体事实与它在内容包里的种类不一致/)).toBeTruthy();
    expect(document.querySelector("[data-nl-prepared-preview='preview']")).toBeNull();
  });

  it("refuses a content type that this kind does not allow", async () => {
    mountWithDescriptor({ ...DESCRIPTOR, content_type: "application/json" });
    const open = (await screen.findAllByRole("button", { name: "在工作台中查看" }))[0]!;
    reportNative("clip-1", 12.5);
    fireEvent.click(open);
    expect(await screen.findByText(/不是这一类内容允许的类型/)).toBeTruthy();
    expect(document.querySelector("[data-nl-prepared-preview='preview']")).toBeNull();
  });

  it("fails closed when the context does not carry the package's artifact reference", async () => {
    mountWithDescriptor(DESCRIPTOR, CONTEXT_WITHOUT_ARTIFACTS);
    const open = (await screen.findAllByRole("button", { name: "在工作台中查看" }))[0]!;
    reportNative("clip-1", 12.5);
    fireEvent.click(open);
    expect(await screen.findByText(/当前上下文没有它的产物引用/)).toBeTruthy();
    expect(document.querySelector("[data-nl-prepared-preview='preview']")).toBeNull();
  });

  it("refuses a descriptor whose package digest is not the package's own", async () => {
    mountWithDescriptor({ ...DESCRIPTOR, package_digest: "0".repeat(64) });
    const open = (await screen.findAllByRole("button", { name: "在工作台中查看" }))[0]!;
    reportNative("clip-1", 12.5);
    fireEvent.click(open);
    expect(await screen.findByText(/内容包摘要与当前内容包不符/)).toBeTruthy();
    expect(document.querySelector("[data-nl-prepared-preview='preview']")).toBeNull();
  });
});

describe("the controlled listings, page by page", () => {
  it("reads the next page with the Host's own cursor and says what is still missing", async () => {
    const asked: Array<string | undefined> = [];
    const client = gatewayStub({
      uiCall: async (surface, operation, input) => {
        const key = `${surface}/${operation}`;
        if (key === "local-assets.v1/local-source-files.read") {
          const cursor = (input as { cursor?: string }).cursor;
          asked.push(cursor);
          return cursor === undefined
            ? { ...LISTING, cursor_next: "cursor-2" }
            : { ...LISTING, items: [{ ...LISTING.items[0]!, candidate_id: "cand-2", display_name: "屏幕录制 B" }], cursor_next: null };
        }
        const answer = DEFAULT_ANSWERS[key];
        if (answer === undefined) {
          throw new GatewayApiError(503, "CAPABILITY_UNAVAILABLE", "该能力当前不可用，未伪造可用。");
        }
        return answer;
      },
    });
    mountPanel(client);
    await waitFor(() => { expect(asked).toHaveLength(1); });
    // The first page says that it is not the whole listing.
    expect(screen.getByText(/当前只显示 Host 返回的第 1 页：还有更多候选没有显示/)).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "加载更多候选" }));
    await waitFor(() => { expect(asked).toEqual([undefined, "cursor-2"]); });
    await waitFor(() => {
      expect(screen.getByRole("radio", { name: /屏幕录制 B/ })).toBeTruthy();
    });
    // The whole listing is on screen now, and it says so.
    expect(screen.queryByText(/还有更多候选没有显示/)).toBeNull();
  });

  it("starts again at the first page when the cursor has expired", async () => {
    const asked: Array<string | undefined> = [];
    const client = gatewayStub({
      uiCall: async (surface, operation, input) => {
        const key = `${surface}/${operation}`;
        if (key === "local-assets.v1/local-source-files.read") {
          const cursor = (input as { cursor?: string }).cursor;
          asked.push(cursor);
          if (cursor !== undefined) {
            throw new GatewayApiError(410, "CURSOR_EXPIRED", "游标已过期。");
          }
          return { ...LISTING, cursor_next: "cursor-2" };
        }
        const answer = DEFAULT_ANSWERS[key];
        if (answer === undefined) {
          throw new GatewayApiError(503, "CAPABILITY_UNAVAILABLE", "该能力当前不可用，未伪造可用。");
        }
        return answer;
      },
    });
    mountPanel(client);
    await waitFor(() => { expect(asked).toHaveLength(1); });
    fireEvent.click(screen.getByRole("button", { name: "加载更多候选" }));
    // The stale cursor is refused, and the listing starts again at the first page.
    await waitFor(() => { expect(asked).toEqual([undefined, "cursor-2", undefined]); });
    expect(screen.getAllByRole("alert").map((alert) => alert.textContent).join("\n")).toContain("已过期");
  });
});

describe("the controlled listings, at the edges", () => {
  it("starts the inventory again at the first page when its cursor has expired", async () => {
    const asked: Array<string | undefined> = [];
    const client = gatewayStub({
      uiCall: async (surface, operation, input) => {
        const key = `${surface}/${operation}`;
        if (key === "local-assets.v1/local-assets.read.ui") {
          const cursor = (input as { cursor?: string }).cursor;
          asked.push(cursor);
          if (cursor !== undefined) {
            throw new GatewayApiError(410, "CURSOR_EXPIRED", "游标已过期。");
          }
          return { ...INVENTORY, cursor_next: "cursor-2" };
        }
        const answer = DEFAULT_ANSWERS[key];
        if (answer === undefined) {
          throw new GatewayApiError(503, "CAPABILITY_UNAVAILABLE", "该能力当前不可用，未伪造可用。");
        }
        return answer;
      },
    });
    mountPanel(client);
    await waitFor(() => { expect(asked).toHaveLength(1); });
    fireEvent.click(screen.getByRole("button", { name: "加载更多已登记素材" }));
    await waitFor(() => { expect(asked).toEqual([undefined, "cursor-2", undefined]); });
    expect(screen.getAllByRole("alert").map((alert) => alert.textContent).join("\n")).toContain("已过期");
  });

  it("discards the cursors and the pages when the project changes", async () => {
    const asked: Array<{ project: string; cursor?: string | undefined }> = [];
    const client = gatewayStub({
      uiCall: async (surface, operation, input) => {
        const key = `${surface}/${operation}`;
        if (key === "local-assets.v1/local-source-files.read") {
          const request = input as { project_id: string; cursor?: string };
          asked.push({ project: request.project_id, cursor: request.cursor });
          return request.project_id === "project-1"
            ? { ...LISTING, cursor_next: "cursor-2" }
            : { ...LISTING, project_id: "project-2", items: [], cursor_next: null };
        }
        const answer = DEFAULT_ANSWERS[key];
        if (answer === undefined) {
          throw new GatewayApiError(503, "CAPABILITY_UNAVAILABLE", "该能力当前不可用，未伪造可用。");
        }
        return answer;
      },
    });
    const view = mountPanel(client);
    await waitFor(() => { expect(asked.length).toBeGreaterThan(0); });
    expect(asked[0]!.project).toBe("project-1");

    view.rerender(<M5Panel client={client} targetProjectId="project-2" />);
    await waitFor(() => {
      expect(asked.some((entry) => entry.project === "project-2")).toBe(true);
    });
    // The other project's cursor was not carried over.
    expect(asked.filter((entry) => entry.project === "project-2")
      .every((entry) => entry.cursor === undefined)).toBe(true);
  });

  it("does not let a late page of the previous project land on the new one", async () => {
    let resolveOld: ((value: unknown) => void) | null = null;
    const client = gatewayStub({
      uiCall: async (surface, operation, input) => {
        const key = `${surface}/${operation}`;
        if (key === "local-assets.v1/local-source-files.read") {
          const request = input as { project_id: string; cursor?: string };
          if (request.project_id === "project-1" && request.cursor !== undefined) {
            return await new Promise((resolve) => { resolveOld = resolve; });
          }
          return request.project_id === "project-1"
            ? { ...LISTING, cursor_next: "cursor-2" }
            : { ...LISTING, project_id: "project-2", items: [], cursor_next: null };
        }
        const answer = DEFAULT_ANSWERS[key];
        if (answer === undefined) {
          throw new GatewayApiError(503, "CAPABILITY_UNAVAILABLE", "该能力当前不可用，未伪造可用。");
        }
        return answer;
      },
    });
    const view = mountPanel(client);
    await waitFor(() => {
      expect(screen.getByRole("radio", { name: /麦克风录音 A/ })).toBeTruthy();
    });
    // The second page of the first project is on its way…
    fireEvent.click(screen.getByRole("button", { name: "加载更多候选" }));
    // …and the project changes while it is.
    view.rerender(<M5Panel client={client} targetProjectId="project-2" />);
    await waitFor(() => {
      expect(screen.queryByRole("radio", { name: /麦克风录音 A/ })).toBeNull();
    });
    // The late page arrives: it must not land on the new project.
    await act(async () => {
      resolveOld?.({ ...LISTING, items: [{ ...LISTING.items[0]!, candidate_id: "cand-old" }], cursor_next: null });
      await Promise.resolve();
    });
    expect(screen.queryByRole("radio", { name: /麦克风录音 A/ })).toBeNull();
    expect(screen.queryByRole("radio", { name: /cand-old/ })).toBeNull();
  });
});

/**
 * The four facts stay apart: the decision, the adoption, the commit and the native
 * acknowledgement.
 *
 * These cases are pure: no Host, no listener, no browser, no fixture.
 */
describe("the review adoption state", () => {
  const digest = "a".repeat(64);
  const otherDigest = "b".repeat(64);
  const decisionOf = (choice: string, id = "dec-1") => ({
    decision_id: id,
    project_id: "project-1",
    run_id: "run-1",
    package_id: "pkg-1",
    package_version: 1,
    input_digest: digest,
    output_digest: digest,
    quality_digest: digest,
    choice,
    principal_id: "principal-1",
    channel: "trusted_ui",
    recorded_at: "2026-11-12T00:00:00.000Z",
    approval: null,
  }) as never;
  const facts = (revision: number, snapshot = "snap-1", source = digest) => ({
    project_revision: revision, snapshot_id: snapshot, source_digest: source,
  });

  it("says that nothing was requested when there is no decision", () => {
    expect(reviewAdoptionState({ decision: null, atDecision: null, current: null }).state).toBe("not_requested");
  });

  it("says that nothing was requested when the decision did not ask for an adoption", () => {
    const state = reviewAdoptionState({
      decision: decisionOf("accept"),
      atDecision: facts(3),
      current: facts(3),
    });
    expect(state.state).toBe("not_requested");
  });

  it("keeps the adoption pending while the project's own revision has not moved", () => {
    const state = reviewAdoptionState({
      decision: decisionOf("accept_and_adopt"),
      atDecision: facts(3),
      current: facts(3),
    });
    expect(state.state).toBe("requested");
  });

  it("does not credit this adoption with a commit that moved the revision for another reason", () => {
    // The revision advanced by one, but nothing binds that commit to this decision: an
    // unrelated native edit, another adoption, or anything else that commits.
    const state = reviewAdoptionState({
      decision: decisionOf("accept_and_adopt"),
      atDecision: facts(3),
      current: facts(4, "snap-2", otherDigest),
    });
    expect(state.state).toBe("requested");
    expect(state.reason).toContain("没有与这次决定绑定的提交记录");
  });

  it("does not credit this adoption with a commit that is bound to another decision", () => {
    const state = reviewAdoptionState({
      decision: decisionOf("accept_and_adopt"),
      atDecision: facts(3),
      current: facts(4, "snap-2", otherDigest),
      committed: {
        decision: decisionOf("accept_and_adopt", "dec-other"),
        project_revision: 4,
        snapshot_id: "snap-2",
        source_digest: otherDigest,
      },
    });
    expect(state.state).toBe("unknown");
    expect(state.reason).toContain("另一个决定");
  });

  it("does not credit this adoption with a commit that names the wrong target", () => {
    // The commit is bound to this decision, but it is not the project's current source.
    const state = reviewAdoptionState({
      decision: decisionOf("accept_and_adopt"),
      atDecision: facts(3),
      current: facts(4, "snap-2", otherDigest),
      committed: {
        decision: decisionOf("accept_and_adopt"),
        project_revision: 4,
        snapshot_id: "snap-other",
        source_digest: otherDigest,
      },
    });
    expect(state.state).toBe("unknown");
    expect(state.reason).toContain("快照或内容摘要");
  });

  it("registers the adoption when a commit is bound to this decision and is the current one", () => {
    const state = reviewAdoptionState({
      decision: decisionOf("accept_and_adopt"),
      atDecision: facts(3),
      current: facts(4, "snap-2", otherDigest),
      committed: {
        decision: decisionOf("accept_and_adopt"),
        project_revision: 4,
        snapshot_id: "snap-2",
        source_digest: otherDigest,
      },
    });
    expect(state.state).toBe("registered");
  });

  it("says unknown rather than guessing when the facts cannot be lined up", () => {
    expect(reviewAdoptionState({
      decision: decisionOf("accept_and_adopt"),
      atDecision: null,
      current: facts(4),
    }).state).toBe("unknown");
    expect(reviewAdoptionState({
      decision: decisionOf("accept_and_adopt"),
      atDecision: facts(3),
      current: null,
    }).state).toBe("unknown");
  });

  it("never claims a native load from the adoption", () => {
    const state = reviewAdoptionState({
      decision: decisionOf("accept_and_adopt"),
      atDecision: facts(3),
      current: facts(4, "snap-2", otherDigest),
      committed: {
        decision: decisionOf("accept_and_adopt"),
        project_revision: 4,
        snapshot_id: "snap-2",
        source_digest: otherDigest,
      },
    });
    expect(state.reason).toContain("提交与原生确认仍是两件事");
  });
});
/**
 * The Studio bridge that reports into the native observation ingress.
 *
 * The bridge is the real source that the Gateway serves to the editor, so the cases
 * below evaluate that exact source in a controlled sandbox: they are not a
 * re-implementation of it, and they load nothing from the network.
 */
describe("the Studio bridge and the native observation", () => {
  const bridgeOf = (options: { readonly session?: boolean; readonly storedSequence?: number } = {}) => {
    const sent: Array<{ readonly url: string; readonly body: Record<string, unknown> }> = [];
    const store = () => {
      const values = new Map<string, string>();
      return {
        getItem: (key: string) => values.get(key) ?? null,
        setItem: (key: string, value: string) => { values.set(key, value); },
        removeItem: (key: string) => { values.delete(key); },
        clear: () => { values.clear(); },
      };
    };
    const session = store();
    const shared = store();
    if (options.session !== false) session.setItem("narralens.native.session", JSON.stringify({ csrf: "c".repeat(43) }));
    if (options.storedSequence !== undefined) session.setItem("narralens.native.observation.sequence", String(options.storedSequence));
    const element = () => ({ id: "", style: {}, setAttribute: () => undefined, appendChild: () => undefined });
    const document = {
      body: { contains: () => false, appendChild: () => undefined },
      head: { appendChild: () => undefined },
      documentElement: {},
      addEventListener: () => undefined,
      createElement: element,
    };
    const windowStub: Record<string, unknown> = {
      location: { search: "" },
      dispatchEvent: () => undefined,
      addEventListener: () => undefined,
    };
    const sandbox: Record<string, unknown> = {
      window: windowStub,
      document,
      sessionStorage: session,
      localStorage: shared,
      CustomEvent: class { constructor(readonly type: string, readonly init: { detail: unknown }) {} },
      MutationObserver: class { observe(): void {} },
      URLSearchParams, AbortController, setTimeout, clearTimeout,
      JSON, String, Number, Object, Array, Boolean, parseInt, isFinite, console,
      fetch: async (input: unknown, init?: { body?: string }) => {
        sent.push({ url: String(input), body: JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown> });
        const envelope=JSON.parse(String(init?.body));return { ok: true, status: 200, text:async()=>JSON.stringify({format:"narralens.native-observation-outcome@1",accepted:true,reason:"OBSERVED",sequence:envelope.sequence}) };
      },
    };
    vm.createContext(sandbox);
    vm.runInContext(STUDIO_HOST_BRIDGE_SCRIPT, sandbox);
    return {
      sent,
      host: windowStub.openfilmHost as {
        narralensObservation: { onDocumentState: (state: unknown) => void };
        narralensHydration: { onState: (state: unknown) => void };
        onSelection: (selection: unknown) => void;
      },
      session,
    };
  };

  it("reports a document event with a strictly increasing sequence", async () => {
    const bridge = bridgeOf();
    bridge.host.narralensObservation.onDocumentState({
      protocol_version: 1, kind: "invalidated", project_id: "n1",
      editor_view_id: "view1", document_epoch: 1, reason: "dirty",
    });
    bridge.host.narralensObservation.onDocumentState({
      protocol_version: 1, kind: "invalidated", project_id: "n1",
      editor_view_id: "view1", document_epoch: 2, reason: "dirty",
    });
    expect(bridge.sent.length).toBe(1);
    await waitFor(()=>expect(bridge.sent.length).toBe(2));
    expect(bridge.sent[0]?.url).toBe("/narralens/native/observation");
    expect(bridge.sent[0]?.body.format).toBe("narralens.native-observation@1");
    expect(bridge.sent[0]?.body.event_kind).toBe("document");
    expect(bridge.sent[1]?.body.sequence).toBe(2);
  });

  it("reports a hydration event with the four parts it carries", () => {
    const bridge = bridgeOf();
    bridge.host.narralensHydration.onState({
      project_id: "n1", editor_view_id: "view1", document_epoch: 1, hydration_epoch: 4,
      parts: {
        settings: { state: "hydrated", origin: "project", effective_sha256: "a".repeat(64) },
        subtitle_style: { state: "pending", origin: "project", effective_sha256: null },
        captions: { state: "pending", origin: "project", effective_sha256: null },
        markers: { state: "pending", origin: "project", effective_sha256: null },
      },
    });
    expect(bridge.sent.length).toBe(1);
    expect(bridge.sent[0]?.body.event_kind).toBe("hydration");
    const event = bridge.sent[0]?.body.event as { hydration_epoch: number };
    expect(event.hydration_epoch).toBe(4);
  });

  it("reports a selection when it changes, and not on every report", async () => {
    const bridge = bridgeOf();
    const selection = { projectId: "n1", time: 1, refs: [{ kind: "clip", id: "shot1" }] };
    bridge.host.onSelection(selection);
    bridge.host.onSelection(selection);
    expect(bridge.sent.length).toBe(1);
    expect(bridge.sent[0]?.body.event_kind).toBe("selection");
    // The playhead moved, but the selection itself did not: the Host owns the
    // selection version, and a moved playhead is not a changed selection.
    bridge.host.onSelection({ ...selection, time: 2 });
    expect(bridge.sent.length).toBe(1);
    // The selected clip changed: that is a changed selection.
    bridge.host.onSelection({ ...selection, time: 2, refs: [{ kind: "clip", id: "shot2" }] });
    await waitFor(()=>expect(bridge.sent.length).toBe(2));
  });

  it("sends nothing at all without a native session", () => {
    const bridge = bridgeOf({ session: false });
    bridge.host.narralensObservation.onDocumentState({
      protocol_version: 1, kind: "invalidated", project_id: "n1",
      editor_view_id: "view1", document_epoch: 1, reason: "dirty",
    });
    bridge.host.onSelection({ projectId: "n1", time: 1, refs: [] });
    expect(bridge.sent.length).toBe(0);
  });

  it("keeps the sequence above what an earlier session already sent", () => {
    // The counter is read when the bridge loads, so a reload of the editor starts
    // above the number the previous page already used.
    const bridge = bridgeOf({ storedSequence: 40 });
    bridge.host.narralensObservation.onDocumentState({
      protocol_version: 1, kind: "invalidated", project_id: "n1",
      editor_view_id: "view1", document_epoch: 1, reason: "dirty",
    });
    expect(bridge.sent[0]?.body.sequence).toBe(41);
  });
});

/**
 * The committed revision is its own fact.
 */
describe("the committed revision and the adoption", () => {
  it("shows the project's committed revision on its own line, apart from the adoption", () => {
    render(
      <CreativeReviewPanel
        package={PACKAGE}
        decision={{
          decision_id: "decision-1",
          project_id: "project-1",
          run_id: "run-1",
          package_id: PACKAGE.package_id,
          package_version: PACKAGE.version,
          input_digest: PACKAGE.input_digest,
          output_digest: PACKAGE.output_digest,
          quality_digest: PACKAGE.quality_digest,
          choice: "accept_and_adopt",
          principal_id: "operator",
          channel: "trusted_ui",
          recorded_at: "2026-11-12T00:00:00.000Z",
          approval: null,
        }}
        adoption={{ state: "requested", reason: "决定已登记；实际提交与原生确认尚未取得，采用保持待完成。" }}
        committedRevision={4}
      />,
    );
    // The commit is visible, and it is not the adoption.
    const committed = document.querySelector("[data-nl-review-committed]");
    expect(committed?.textContent).toContain("4");
    const adoption = document.querySelector("[data-nl-review-adoption]");
    expect(adoption?.getAttribute("data-nl-review-adoption")).toBe("requested");
  });

  it("shows no revision line when there is no revision to show", () => {
    render(<CreativeReviewPanel package={PACKAGE} committedRevision={null} />);
    expect(document.querySelector("[data-nl-review-committed]")).toBeNull();
  });

  it("names the revision the editor has not confirmed yet", () => {
    const context = {
      ...CONTEXT_WITH_RUN, native_sync: "pending" as const, project_revision: 7,
    };
    const state = nativeSyncStateFromItsOwnModule(context);
    expect(state.state).toBe("pending");
    expect(state.reason).toContain("7");
  });
});

it('uses personal stage names in the summary, rail and node dialog without changing legacy labels',()=>{
 render(<WorkflowTopBar workflow={WORKFLOW} stageLabels={{sample:'完整粗剪'}} expanded />);
 expect(screen.getByText('等你决定：完整粗剪')).toBeTruthy();
 fireEvent.click(screen.getByRole('button',{name:'完整粗剪 待你决定'}));
 expect(screen.getByRole('heading',{name:'完整粗剪'})).toBeTruthy();
});

// NL006: actual Studio clip refs do not always carry a marked range.
// These are component input fixtures, never manufactured Host loaded acknowledgements.
describe('NL006 native edit observation',()=>{
 it('keeps the whole selected clip when native range is null and rounds millisecond cursor correctly',async()=>{
  const v=mountPanel();await flush();
  fireEvent(window,new CustomEvent('narralens:studio-selection',{detail:{refs:[{kind:'clip',id:'clip-1'}],time:.033,range:null}}));await flush();
  const panel=v.container.querySelector('[data-narralens-panel="ready"]') as HTMLElement;
  expect(panel.dataset.selectionRange).toBe('0-900');expect(panel.dataset.playhead).toBe('1');
 });
 it('lets native editing own arrow keys, and follows the resulting observation instead of running a second cursor',async()=>{
  const v=mountPanel();await flush();const key=new KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true,cancelable:true});document.dispatchEvent(key);await flush();expect(key.defaultPrevented).toBe(false);
  expect((v.container.querySelector('[data-narralens-panel="ready"]') as HTMLElement).dataset.playhead).toBe('0');
  fireEvent(window,new CustomEvent('narralens:studio-selection',{detail:{refs:[{kind:'clip',id:'clip-1'}],time:.033,range:null}}));await flush();
  expect((v.container.querySelector('[data-narralens-panel="ready"]') as HTMLElement).dataset.playhead).toBe('1');
 });
 it('wires dependency refresh to serialized real reads, never task execution',async()=>{
  const calls:string[]=[];const client=gatewayStub({uiCall:async(surface,operation)=>{const key=surface+'/'+operation;calls.push(key);const answer=DEFAULT_ANSWERS[key];if(answer===undefined)throw new Error(key);return answer;}});mountPanel(client);await flush();calls.length=0;
  fireEvent.click(screen.getByRole('button',{name:'打开系统面板（可继续剪辑）'}));fireEvent.click(screen.getByRole('button',{name:'读取依赖状态'}));await flush();
  expect(calls).toContain('agent.v1/health.read');expect(calls.every(k=>['agent.v1/health.read','agent.v1/context.read','agent.v1/workflow.read'].includes(k))).toBe(true);
 });
});

it('NL006 follows the actual native cursor without inventing a selected clip',async()=>{
 const v=mountPanel();await flush();fireEvent(window,new CustomEvent('narralens:studio-selection',{detail:{refs:[],time:.067,range:null}}));await flush();const panel=v.container.querySelector('[data-narralens-panel="ready"]') as HTMLElement;expect(panel.dataset.selectionClip).toBe('');expect(panel.dataset.playhead).toBe('2');
});

it('keeps the nonmodal system panel open when Escape closes a workflow modal',()=>{const close=vi.fn();render(<><WorkflowTopBar workflow={WORKFLOW}/><SystemControlPanel health={null} nowMs={Date.now()} open onClose={close}/></>);fireEvent.click(screen.getByRole('button',{name:'工作流'}));fireEvent.click(screen.getByRole('button',{name:/样片/}));expect(screen.getByRole('dialog')).toBeTruthy();fireEvent.keyDown(document,{key:'Escape'});expect(screen.queryByRole('dialog')).toBeNull();expect(close).not.toHaveBeenCalled();expect(screen.getByRole('heading',{name:'系统控制'})).toBeTruthy();});

it('checks modal ownership before a bubble listener can remove the dialog',()=>{const close=vi.fn(),dialog=document.createElement('div');dialog.setAttribute('role','dialog');dialog.setAttribute('aria-modal','true');document.body.appendChild(dialog);const remove=()=>dialog.remove();document.addEventListener('keydown',remove);try{render(<SystemControlPanel health={null} nowMs={Date.now()} open onClose={close}/>);fireEvent.keyDown(document,{key:'Escape'});expect(close).not.toHaveBeenCalled();}finally{document.removeEventListener('keydown',remove);dialog.remove();}});

/**
 * NL-009 R2: a cached run may not produce a retry focus or a write surface while the
 * connection is not known to be live. The retry affordance is only offered for a run
 * the Host currently says may be retried.
 */
it('offers the retry focus only for a currently observed run the Host says may be retried', async () => {
  const client = gatewayStub({
    uiCall: async (surface, operation) => {
      const key = `${surface}/${operation}`;
      if (key === "agent.v1/context.read") {
        return { ...CONTEXT_WITH_RUN, active_run: PERSONAL_FAILED_RUN };
      }
      const answer = DEFAULT_ANSWERS[key];
      if (answer === undefined) throw new GatewayApiError(503, "CAPABILITY_UNAVAILABLE", "该能力当前不可用，未伪造可用。");
      return answer;
    },
  });
  mountPanel(client); await flush();
  expect(document.querySelector("[data-nl-run-authorization]")).not.toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "打开系统面板（可继续剪辑）" }));
  expect(screen.getByRole("button", { name: "前往重试当前制作" })).toBeTruthy();
});

it('withholds the retry focus and the run authorization once a later read cannot confirm the connection', async () => {
  let lost = false;
  const client = gatewayStub({
    uiCall: async (surface, operation) => {
      const key = `${surface}/${operation}`;
      if (key === "agent.v1/context.read") {
        // The first read answers; a later poll cannot be confirmed.
        if (lost) throw new GatewayApiError(503, "CAPABILITY_UNAVAILABLE", "该能力当前不可用，未伪造可用。");
        return { ...CONTEXT_WITH_RUN, active_run: PERSONAL_FAILED_RUN };
      }
      const answer = DEFAULT_ANSWERS[key];
      if (answer === undefined) throw new GatewayApiError(503, "CAPABILITY_UNAVAILABLE", "该能力当前不可用，未伪造可用。");
      return answer;
    },
  });
  mountPanel(client); await flush();
  // While the connection is observed, the retry focus and the authorization are offered.
  expect(document.querySelector("[data-nl-run-authorization]")).not.toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "打开系统面板（可继续剪辑）" }));
  expect(screen.getByRole("button", { name: "前往重试当前制作" })).toBeTruthy();

  // The connection is lost. The cached run stays on screen, but it may no longer produce
  // a retry focus or a write surface.
  lost = true;
  await act(async () => { await new Promise((done) => { setTimeout(done, 1_700); }); });
  await flush();
  expect(document.querySelector("[data-nl-observation='unavailable']")).not.toBeNull();
  expect(document.querySelector("[data-nl-run-authorization]")).toBeNull();
  expect(screen.queryByRole("button", { name: "前往重试当前制作" })).toBeNull();
});

/* -------------------------------------------------------------------------------------- */
/* NL-013 D-05/D-06: the chapter locator and the feedback loop, inside the existing M5 panel */
/* -------------------------------------------------------------------------------------- */

interface RecordedCall {
  readonly surface: string;
  readonly operation: string;
  readonly input: unknown;
}

interface StubFeedbackFact {
  readonly feedback_id: string;
  readonly project_id: string;
  readonly run_id: string;
  readonly snapshot_id: string;
  readonly source_digest: string;
  readonly revision: number;
  readonly target: unknown;
  readonly observed_start_frame: number;
  readonly observed_end_frame_exclusive: number;
  readonly body: string;
  readonly created_by: string;
  readonly created_at: string;
}

const FEEDBACK_DIGEST = "9".repeat(64);

/** The committed directory of the current revision, as the Host reads it. */
const CHAPTER_INDEX_READY = {
  status: "ready",
  project_id: "project-1",
  run_id: "run-1",
  project_revision: 3,
  snapshot_id: "snapshot-3",
  source_digest: FEEDBACK_DIGEST,
  index: {
    format: "narralens.chapter-index@1",
    project_id: "project-1",
    snapshot_id: "snapshot-3",
    source_digest: FEEDBACK_DIGEST,
    revision: 3,
    fps: 30,
    frame_count: 900,
    chapters: [{
      chapter_key: "chapter-1", ordinal: 0, paragraph_ids: ["para-1"], shot_ids: ["shot-1"],
      scene_ids: ["scene-1"], start_frame: 0, end_frame_exclusive: 900, contiguous: true,
    }],
    paragraphs: [{
      paragraph_id: "para-1", chapter_key: "chapter-1", shot_ids: ["shot-1"],
      start_frame: 0, end_frame_exclusive: 900,
    }],
    shots: [{
      shot_id: "shot-1", paragraph_id: "para-1", clip_ids: ["clip-1"],
      start_frame: 0, end_frame_exclusive: 900, scene_id: "scene-1",
    }],
    unassigned_paragraph_ids: [],
    consumer_graph: "present",
  },
};

/** The directory of the OTHER project, so a switch can be answered honestly. */
const CHAPTER_INDEX_OTHER_PROJECT = {
  ...CHAPTER_INDEX_READY,
  project_id: "project-2",
  run_id: "run-2",
  index: { ...CHAPTER_INDEX_READY.index, project_id: "project-2" },
};

/**
 * A revision that declares NO chapter at all.
 *
 * Every paragraph of it is unassigned, and so are its shots and the scene the storyboard
 * binds to one of them. The ids and the frames are the Host's own.
 */
const CHAPTER_INDEX_NO_CHAPTER = {
  status: "ready",
  project_id: "project-1",
  run_id: "run-1",
  project_revision: 3,
  snapshot_id: "snapshot-3",
  source_digest: FEEDBACK_DIGEST,
  index: {
    format: "narralens.chapter-index@1",
    project_id: "project-1",
    snapshot_id: "snapshot-3",
    source_digest: FEEDBACK_DIGEST,
    revision: 3,
    fps: 30,
    frame_count: 1200,
    chapters: [],
    paragraphs: [
      {
        paragraph_id: "para-free-1", chapter_key: null, shot_ids: ["shot-free-1"],
        start_frame: 0, end_frame_exclusive: 300,
      },
      {
        paragraph_id: "para-free-2", chapter_key: null, shot_ids: ["shot-free-2"],
        start_frame: 300, end_frame_exclusive: 1200,
      },
    ],
    shots: [
      {
        shot_id: "shot-free-1", paragraph_id: "para-free-1", clip_ids: ["clip-free-1"],
        start_frame: 0, end_frame_exclusive: 300, scene_id: null,
      },
      {
        shot_id: "shot-free-2", paragraph_id: "para-free-2", clip_ids: ["clip-free-2"],
        start_frame: 300, end_frame_exclusive: 1200, scene_id: "scene-free-1",
      },
    ],
    unassigned_paragraph_ids: ["para-free-1", "para-free-2"],
    consumer_graph: "present",
  },
};

/** A revision that declares one chapter AND leaves targets outside of it. */
const CHAPTER_INDEX_WITH_UNASSIGNED = {
  ...CHAPTER_INDEX_READY,
  index: {
    ...CHAPTER_INDEX_READY.index,
    frame_count: 1200,
    paragraphs: [
      ...CHAPTER_INDEX_READY.index.paragraphs,
      {
        paragraph_id: "para-free-1", chapter_key: null, shot_ids: ["shot-free-1"],
        start_frame: 900, end_frame_exclusive: 1200,
      },
    ],
    shots: [
      ...CHAPTER_INDEX_READY.index.shots,
      {
        shot_id: "shot-free-1", paragraph_id: "para-free-1", clip_ids: ["clip-free-2"],
        start_frame: 900, end_frame_exclusive: 1200, scene_id: "scene-free-1",
      },
    ],
    unassigned_paragraph_ids: ["para-free-1"],
  },
};

/** One anchored opinion of run-1: the shot the operator was looking at. */
const FEEDBACK_FACT: StubFeedbackFact = {
  feedback_id: "fb-1",
  project_id: "project-1",
  run_id: "run-1",
  snapshot_id: "snapshot-3",
  source_digest: FEEDBACK_DIGEST,
  revision: 3,
  target: {
    format: "narralens.feedback-anchor-target@1",
    kind: "shot",
    shot_id: "shot-1",
    offset_start_frame: 300,
    offset_end_frame_exclusive: 330,
  },
  observed_start_frame: 300,
  observed_end_frame_exclusive: 330,
  body: "这一镜的字幕挡住了关键关系。",
  created_by: "creator-1",
  created_at: "2026-11-11T00:00:00.000Z",
};

/** One anchored opinion of the other run — it must never show up under run-1. */
const FEEDBACK_FACT_OTHER_RUN: StubFeedbackFact = {
  ...FEEDBACK_FACT,
  feedback_id: "fb-9",
  project_id: "project-2",
  run_id: "run-2",
  body: "这一轮的意见。",
};

const RUN_OTHER_PROJECT = {
  ...RUN,
  project_id: "project-2",
  run_id: "run-2",
  scope: { ...RUN.scope, project_id: "project-2", run_id: "run-2" },
};

const CONTEXT_OTHER_PROJECT: Context = {
  ...CONTEXT_WITH_RUN,
  project_id: "project-2",
  active_run: RUN_OTHER_PROJECT as never,
};

interface FeedbackStubOptions {
  readonly calls: RecordedCall[];
  /** The anchor of every opinion no longer resolves. */
  readonly stale?: boolean;
  /** The chapter index answer carries a field outside the contract. */
  readonly chapterIndexExtra?: boolean;
  /** The feedback read answer carries a field outside the contract. */
  readonly readExtra?: boolean;
  /** The directory of this run, when the case needs its own. */
  readonly chapterIndex?: unknown;
}

/**
 * The Host's side of the feedback loop.
 *
 * It answers the four feedback operations, records every call, and answers everything
 * else with the shared fixtures. The facts it returns are the contract's own shape.
 */
function feedbackStub(options: FeedbackStubOptions) {
  const calls = options.calls;
  const stale = options.stale ?? false;
  const facts: StubFeedbackFact[] = [FEEDBACK_FACT, FEEDBACK_FACT_OTHER_RUN];
  const resolved = new Set<string>();

  const resolutionOf = (fact: StubFeedbackFact) => ({
    resolution_id: `res-${fact.feedback_id}`,
    project_id: fact.project_id,
    feedback_id: fact.feedback_id,
    resolved_by: "creator-1",
    resolved_at: "2026-11-11T02:00:00.000Z",
    note: "已经改过字幕。",
  });

  const itemsOf = (runId: string | null) => facts
    .filter((fact) => runId === null || fact.run_id === runId)
    .map((fact) => ({
      item: {
        feedback: fact,
        resolution: resolved.has(fact.feedback_id) ? resolutionOf(fact) : null,
      },
      current_projection: {
        snapshot_id: fact.snapshot_id,
        project_revision: fact.revision,
        source_digest: fact.source_digest,
        anchor_resolution: stale
          ? { state: "stale", feedback_id: fact.feedback_id, reason: "not_found" }
          : {
              state: "resolved",
              feedback_id: fact.feedback_id,
              chapter_key: "chapter-1",
              chapter_ordinal: 0,
              paragraph_ids: ["para-1"],
              shot_ids: ["shot-1"],
              scene_ids: ["scene-1"],
              clip_ids: ["clip-1"],
              start_frame: 300,
              end_frame_exclusive: 330,
              segments: [{ start_frame: 300, end_frame_exclusive: 330, shot_ids: ["shot-1"] }],
              envelope_relocated: false,
              same_source_digest: true,
            },
      },
    }));

  return async (surface: string, operation: string, input: unknown): Promise<unknown> => {
    const key = `${surface}/${operation}`;
    calls.push({ surface, operation, input });
    if (key === "agent.v1/workflow.read") {
      return { ...WORKFLOW, project_id: (input as { project_id: string }).project_id };
    }
    if (key === "agent.v1/context.read") {
      const projectId = (input as { project_id: string }).project_id;
      return projectId === "project-2" ? CONTEXT_OTHER_PROJECT : CONTEXT_WITH_RUN;
    }
    if (key === "agent.v1/chapter.index.read") {
      const runId = (input as { run_id: string }).run_id;
      if (runId === "run-2") return CHAPTER_INDEX_OTHER_PROJECT;
      if (options.chapterIndex !== undefined) return options.chapterIndex;
      return options.chapterIndexExtra === true
        ? { ...CHAPTER_INDEX_READY, extra_field: "不在合同里" }
        : CHAPTER_INDEX_READY;
    }
    if (key === "agent.v1/feedback.read") {
      const answer = {
        items: itemsOf((input as { run_id?: string | null }).run_id ?? null),
        next_after_feedback_id: null,
      };
      return options.readExtra === true
        ? { ...answer, extra_field: "不在合同里" }
        : answer;
    }
    if (key === "agent.v1/feedback.create") {
      const request = input as {
        project_id: string; run_id: string; snapshot_id: string; source_digest: string;
        revision: number; target: unknown; body: string;
      };
      const created: StubFeedbackFact = {
        feedback_id: "fb-new",
        project_id: request.project_id,
        run_id: request.run_id,
        snapshot_id: request.snapshot_id,
        source_digest: request.source_digest,
        revision: request.revision,
        target: request.target,
        observed_start_frame: 300,
        observed_end_frame_exclusive: 330,
        body: request.body,
        created_by: "creator-1",
        created_at: "2026-11-11T03:00:00.000Z",
      };
      facts.push(created);
      return { item: { feedback: created, resolution: null } };
    }
    if (key === "agent.v1/feedback.resolve") {
      const request = input as { feedback_id: string; resolution_note?: string | null };
      const fact = facts.find((entry) => entry.feedback_id === request.feedback_id);
      if (fact === undefined) {
        throw new GatewayApiError(404, "NOT_FOUND", "找不到这条意见。");
      }
      resolved.add(fact.feedback_id);
      return {
        item: {
          feedback: fact,
          resolution: {
            resolution_id: `res-${fact.feedback_id}`,
            project_id: fact.project_id,
            feedback_id: fact.feedback_id,
            resolved_by: "creator-1",
            resolved_at: "2026-11-11T04:00:00.000Z",
            note: request.resolution_note ?? null,
          },
        },
      };
    }
    const answer = DEFAULT_ANSWERS[key];
    if (answer === undefined) {
      throw new GatewayApiError(503, "CAPABILITY_UNAVAILABLE", "该能力当前不可用，未伪造可用。");
    }
    return answer;
  };
}

/** The button that resolves one named opinion. */
function resolveButton(feedbackId: string): HTMLElement {
  const button = document.querySelector<HTMLElement>(`[data-nl-feedback-resolve="${feedbackId}"]`);
  if (button === null) throw new Error(`没有 ${feedbackId} 的确认处理按钮`);
  return button;
}

/** The current selection range of the workbench, as the panel itself reports it. */
function selectionRange(): string | null {
  return document.querySelector("[data-narralens-panel='ready']")?.getAttribute("data-selection-range") ?? null;
}

describe("the chapter locator and the feedback loop, mounted in the M5 panel", () => {
  it("mounts both surfaces in the M5 panel, bound to this project's run", async () => {
    const calls: RecordedCall[] = [];
    mountPanel(gatewayStub({ uiCall: feedbackStub({ calls }) }));
    const locator = await screen.findByRole("region", { name: "章节目录" });
    const panel = await screen.findByRole("region", { name: "章节反馈" });
    expect(locator).toBeTruthy();
    expect(panel).toBeTruthy();
    expect(panel.getAttribute("data-nl-feedback-run")).toBe("run-1");
    expect(panel.getAttribute("data-nl-feedback-project")).toBe("project-1");
    // Nothing is picked before the creator picks something.
    expect(document.querySelector("[data-nl-chapter-selected]")?.getAttribute("data-nl-chapter-selected")).toBe("none");
    // The stored opinions are read back from the Host when the panel is opened.
    await screen.findByText("这一镜的字幕挡住了关键关系。");
    expect(calls.filter((call) => call.operation === "feedback.read").length).toBeGreaterThan(0);
  });

  it("reads the stored opinions back when the panel is opened again", async () => {
    const calls: RecordedCall[] = [];
    const client = gatewayStub({ uiCall: feedbackStub({ calls }) });
    const view = mountPanel(client);
    await screen.findByText("这一镜的字幕挡住了关键关系。");
    const reads = calls.filter((call) => call.operation === "feedback.read").length;
    view.unmount();
    mountPanel(client);
    await screen.findByText("这一镜的字幕挡住了关键关系。");
    expect(calls.filter((call) => call.operation === "feedback.read").length).toBeGreaterThan(reads);
  });

  it("writes an opinion against the current version and the picked anchor", async () => {
    const calls: RecordedCall[] = [];
    mountPanel(gatewayStub({ uiCall: feedbackStub({ calls }) }));
    await screen.findByRole("region", { name: "章节反馈" });
    // The operator looks at a frame range of the first shot.
    reportNative("clip-1", 10);
    await waitFor(() => expect(selectionRange()).toBe("300-330"));
    fireEvent.click(screen.getByRole("button", { name: "读取章节目录" }));
    await screen.findByRole("button", { name: "选择本镜头" });
    fireEvent.click(screen.getByRole("button", { name: "选择本镜头" }));
    fireEvent.change(screen.getByLabelText("对当前锚点的意见"), {
      target: { value: "字幕挡住了关键关系。" },
    });
    fireEvent.click(screen.getByRole("button", { name: "写下意见" }));
    await waitFor(() => expect(calls.filter((call) => call.operation === "feedback.create")).toHaveLength(1));
    const request = calls.find((call) => call.operation === "feedback.create")!.input as Record<string, unknown>;
    // The version is the one that is on screen, not a version of the browser's own.
    expect(request["project_id"]).toBe("project-1");
    expect(request["run_id"]).toBe("run-1");
    expect(request["snapshot_id"]).toBe("snapshot-3");
    expect(request["source_digest"]).toBe(FEEDBACK_DIGEST);
    expect(request["revision"]).toBe(3);
    // The anchor is the shot AND the half-open range inside it that was looked at.
    expect(request["target"]).toEqual({
      format: "narralens.feedback-anchor-target@1",
      kind: "shot",
      shot_id: "shot-1",
      offset_start_frame: 300,
      offset_end_frame_exclusive: 330,
    });
    expect(request["body"]).toBe("字幕挡住了关键关系。");
  });

  it("resolves an opinion only when the creator says so", async () => {
    const calls: RecordedCall[] = [];
    mountPanel(gatewayStub({ uiCall: feedbackStub({ calls }) }));
    await screen.findByText("这一镜的字幕挡住了关键关系。");
    // Nothing is resolved before the creator asks for it.
    expect(document.querySelector("[data-nl-feedback-state='resolved']")).toBeNull();
    expect(calls.filter((call) => call.operation === "feedback.resolve")).toHaveLength(0);
    fireEvent.click(resolveButton("fb-1"));
    await waitFor(() => expect(calls.filter((call) => call.operation === "feedback.resolve")).toHaveLength(1));
    const request = calls.find((call) => call.operation === "feedback.resolve")!.input as Record<string, unknown>;
    expect(request["feedback_id"]).toBe("fb-1");
    await waitFor(() => expect(document.querySelector("[data-nl-feedback-state='resolved']")).not.toBeNull());
    // The original opinion is untouched: a resolution is an appended fact.
    expect(document.querySelector("[data-nl-feedback-body-text='true']")?.textContent).toBe("这一镜的字幕挡住了关键关系。");
  });

  it("clears the previous run's opinions and reads the new run's own", async () => {
    const calls: RecordedCall[] = [];
    const client = gatewayStub({
      workbench: async (projectId?: string) => ({ ...PROJECTION, project_id: projectId ?? "project-1" }),
      uiCall: feedbackStub({ calls }),
    });
    const view = mountPanel(client);
    await screen.findByText("这一镜的字幕挡住了关键关系。");
    view.rerender(<M5Panel client={client} targetProjectId="project-2" />);
    // The previous run's opinion is gone before the new one is on screen.
    await waitFor(() => expect(screen.queryByText("这一镜的字幕挡住了关键关系。")).toBeNull());
    await screen.findByText("这一轮的意见。");
    const panel = document.querySelector("[data-nl-feedback-run]");
    expect(panel?.getAttribute("data-nl-feedback-run")).toBe("run-2");
    expect(panel?.getAttribute("data-nl-feedback-project")).toBe("project-2");
    // The other run's opinion never landed under this run's name.
    expect(calls.filter((call) => call.operation === "feedback.read").every((call) => {
      const request = call.input as { run_id?: string | null };
      return request.run_id === "run-1" || request.run_id === "run-2";
    })).toBe(true);
  });

  it("keeps a stale opinion on its own anchor instead of moving it", async () => {
    const calls: RecordedCall[] = [];
    mountPanel(gatewayStub({ uiCall: feedbackStub({ calls, stale: true }) }));
    await screen.findByText("这一镜的字幕挡住了关键关系。");
    expect(document.querySelector("[data-nl-feedback-stale='not_found']")).not.toBeNull();
    // The original text and the original target are still on screen.
    expect(document.querySelector("[data-nl-feedback-body-text='true']")?.textContent).toBe("这一镜的字幕挡住了关键关系。");
    const target = document.querySelector("[data-nl-feedback-target-of='shot']")?.textContent ?? "";
    expect(target).toContain("shot-1");
    expect(target).toContain("300–330");
    // Nothing was redirected to another shot, and no resolution was invented.
    expect(document.querySelector("[data-nl-feedback-projection='resolved']")).toBeNull();
    expect(document.querySelector("[data-nl-feedback-state='resolved']")).toBeNull();
  });

  it("refuses an answer that carries a field outside the contract", async () => {
    const calls: RecordedCall[] = [];
    mountPanel(gatewayStub({ uiCall: feedbackStub({ calls, chapterIndexExtra: true, readExtra: true }) }));
    await screen.findByRole("region", { name: "章节目录" });
    // The chapter index with the extra field is refused as a whole, not repaired.
    fireEvent.click(screen.getByRole("button", { name: "读取章节目录" }));
    await waitFor(() => expect(document.querySelector("[data-nl-chapter-read-failure='true']")).not.toBeNull());
    expect(document.querySelector("[data-nl-chapter-index='true']")).toBeNull();
    // The feedback read with the extra field is refused as a whole: no item is shown.
    await waitFor(() => expect(document.querySelector("[data-nl-feedback-read-failure='true']")).not.toBeNull());
    expect(document.querySelector("[data-nl-feedback]")).toBeNull();
    expect(screen.queryByText("这一镜的字幕挡住了关键关系。")).toBeNull();
  });

  it("changes no approval gate when an opinion is written and resolved", async () => {
    const calls: RecordedCall[] = [];
    mountPanel(gatewayStub({ uiCall: feedbackStub({ calls }) }));
    await screen.findByText("这一镜的字幕挡住了关键关系。");
    const accept = screen.getByRole("button", { name: "接受" }) as HTMLButtonElement;
    const disabledBefore = accept.disabled;
    const committedBefore = document.querySelector("[data-nl-review-committed]")?.getAttribute("data-nl-review-committed") ?? null;
    // One opinion is written.
    fireEvent.click(screen.getByRole("button", { name: "读取章节目录" }));
    await screen.findByRole("button", { name: "选择本镜头" });
    fireEvent.click(screen.getByRole("button", { name: "选择本镜头" }));
    fireEvent.change(screen.getByLabelText("对当前锚点的意见"), {
      target: { value: "字幕挡住了关键关系。" },
    });
    fireEvent.click(screen.getByRole("button", { name: "写下意见" }));
    await waitFor(() => expect(calls.filter((call) => call.operation === "feedback.create")).toHaveLength(1));
    // And one opinion is resolved.
    fireEvent.click(resolveButton("fb-1"));
    await waitFor(() => expect(calls.filter((call) => call.operation === "feedback.resolve")).toHaveLength(1));
    // The approval gate is exactly as it was.
    const acceptAfter = screen.getByRole("button", { name: "接受" }) as HTMLButtonElement;
    expect(acceptAfter.disabled).toBe(disabledBefore);
    expect(document.querySelector("[data-nl-review-committed]")?.getAttribute("data-nl-review-committed") ?? null).toBe(committedBefore);
    // And nothing about the project itself was written.
    expect(calls.filter((call) => ["review.decide", "change.prepare", "change.apply"].includes(call.operation))).toHaveLength(0);
  });
});

/* -------------------------------------------------------------------------------------- */
/* NL-013 B3/B4: the targets no chapter declares, and the whole shot / whole scene anchor  */
/* -------------------------------------------------------------------------------------- */

describe("the targets that no chapter declares", () => {
  it("reaches them in a directory that declares no chapter at all", async () => {
    const calls: RecordedCall[] = [];
    mountPanel(gatewayStub({ uiCall: feedbackStub({ calls, chapterIndex: CHAPTER_INDEX_NO_CHAPTER }) }));
    await screen.findByRole("region", { name: "章节目录" });
    fireEvent.click(screen.getByRole("button", { name: "读取章节目录" }));
    await waitFor(() => expect(document.querySelector("[data-nl-chapter-index='true']")).not.toBeNull());
    // The directory is there, and it says plainly that no chapter is declared.
    expect(document.querySelector("[data-nl-chapter-empty='true']")).not.toBeNull();
    // The unassigned targets are shown with the Host's own ids and the Host's own frames.
    const unassigned = document.querySelector("[data-nl-unassigned='true']");
    expect(unassigned).not.toBeNull();
    expect(unassigned?.textContent).toContain("para-free-1");
    expect(unassigned?.textContent).toContain("shot-free-1");
    expect(unassigned?.textContent).toContain("scene-free-1");
    expect(unassigned?.textContent).toContain("300–1200");
    // No chapter was invented for them, and no target was hidden.
    expect(document.querySelector("[data-nl-chapter]")).toBeNull();
    expect(document.querySelector("[data-nl-paragraph='para-free-1']")).not.toBeNull();
    expect(document.querySelector("[data-nl-shot='shot-free-1']")).not.toBeNull();
  });

  it("keeps them reachable beside the chapters that are declared", async () => {
    const calls: RecordedCall[] = [];
    mountPanel(gatewayStub({ uiCall: feedbackStub({ calls, chapterIndex: CHAPTER_INDEX_WITH_UNASSIGNED }) }));
    await screen.findByRole("region", { name: "章节目录" });
    fireEvent.click(screen.getByRole("button", { name: "读取章节目录" }));
    await waitFor(() => expect(document.querySelector("[data-nl-unassigned='true']")).not.toBeNull());
    // The declared chapter is untouched.
    const chapter = document.querySelector("[data-nl-chapter='chapter-1']");
    expect(chapter).not.toBeNull();
    expect(chapter?.textContent).toContain("para-1");
    // The unassigned paragraph was NOT moved into the declared chapter.
    expect(chapter?.textContent).not.toContain("para-free-1");
    // The unassigned shot and the scene bound to it are shown with their own frames.
    const unassigned = document.querySelector("[data-nl-unassigned='true']");
    expect(unassigned?.textContent).toContain("shot-free-1");
    expect(unassigned?.textContent).toContain("scene-free-1");
    expect(unassigned?.textContent).toContain("900–1200");
  });

  it("writes an opinion on a whole unassigned shot and reads it back", async () => {
    const calls: RecordedCall[] = [];
    mountPanel(gatewayStub({ uiCall: feedbackStub({ calls, chapterIndex: CHAPTER_INDEX_NO_CHAPTER }) }));
    await screen.findByRole("region", { name: "章节目录" });
    fireEvent.click(screen.getByRole("button", { name: "读取章节目录" }));
    await waitFor(() => expect(document.querySelector("[data-nl-shot-pick='shot-free-2']")).not.toBeNull());
    // The shot is picked whole: nothing of it is selected, so no sub-range is named.
    fireEvent.click(document.querySelector<HTMLElement>("[data-nl-shot-pick='shot-free-2']")!);
    await waitFor(() => expect(document.querySelector("[data-nl-chapter-selected]")?.getAttribute("data-nl-chapter-selected")).toBe("shot"));
    expect(document.querySelector("[data-nl-feedback-target='shot']")?.textContent).not.toContain("段内");
    fireEvent.change(screen.getByLabelText("对当前锚点的意见"), {
      target: { value: "这个镜头还没有章节，但依然要改。" },
    });
    fireEvent.click(screen.getByRole("button", { name: "写下意见" }));
    await waitFor(() => expect(calls.filter((call) => call.operation === "feedback.create")).toHaveLength(1));
    const request = calls.find((call) => call.operation === "feedback.create")!.input as Record<string, unknown>;
    // The whole shot: the identity, and no offset at all. Neither dropped nor invented.
    expect(request["target"]).toEqual({
      format: "narralens.feedback-anchor-target@1",
      kind: "shot",
      shot_id: "shot-free-2",
    });
    // The answer was read back: the opinion is on screen and nothing failed to decode.
    await waitFor(() => expect(document.querySelector("[data-nl-feedback-create-failure='true']")).toBeNull());
    expect(document.querySelector("[data-nl-feedback-read-failure='true']")).toBeNull();
    expect(screen.getByText("这个镜头还没有章节，但依然要改。")).toBeTruthy();
  });

  it("writes an opinion on a whole unassigned scene", async () => {
    const calls: RecordedCall[] = [];
    mountPanel(gatewayStub({ uiCall: feedbackStub({ calls, chapterIndex: CHAPTER_INDEX_NO_CHAPTER }) }));
    await screen.findByRole("region", { name: "章节目录" });
    fireEvent.click(screen.getByRole("button", { name: "读取章节目录" }));
    await waitFor(() => expect(document.querySelector("[data-nl-scene-pick='scene-free-1']")).not.toBeNull());
    fireEvent.click(document.querySelector<HTMLElement>("[data-nl-scene-pick='scene-free-1']")!);
    await waitFor(() => expect(document.querySelector("[data-nl-chapter-selected]")?.getAttribute("data-nl-chapter-selected")).toBe("scene"));
    fireEvent.change(screen.getByLabelText("对当前锚点的意见"), {
      target: { value: "这个场景整体都要改。" },
    });
    fireEvent.click(screen.getByRole("button", { name: "写下意见" }));
    await waitFor(() => expect(calls.filter((call) => call.operation === "feedback.create")).toHaveLength(1));
    const request = calls.find((call) => call.operation === "feedback.create")!.input as Record<string, unknown>;
    // The whole scene: the identity, and no offset at all.
    expect(request["target"]).toEqual({
      format: "narralens.feedback-anchor-target@1",
      kind: "scene",
      scene_id: "scene-free-1",
    });
    await waitFor(() => expect(document.querySelector("[data-nl-feedback-create-failure='true']")).toBeNull());
    expect(screen.getByText("这个场景整体都要改。")).toBeTruthy();
  });
});
