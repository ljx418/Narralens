// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type {
  HealthRead,
  LegacyFixedWorkflowVersion,
  LegacyRunScope,
  RunGate,
  ServiceHealth,
  Workflow,
  WorkflowNode,
  WorkflowRun,
} from "../../../src/contracts/agent-driven-types.js";
import { SystemControlPanel } from "../../../src/app/system/SystemControlPanel.js";

/**
 * NL-009: the system panel tells the truth about the Run and the workflow it was given.
 *
 * Every case here checks one of the promises the panel makes: only read facts appear, a
 * lost connection never lets an older success stand in for the present, and an attempt
 * counter or a visible retry button is never read as proof that a retry worked.
 */

afterEach(() => {
  cleanup();
});

const SAMPLED_AT = new Date(1794000000000).toISOString();
const EXPIRES_AT = new Date(1794000015000).toISOString();
const NOW_MS = 1794000000000;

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

const HEALTH: HealthRead = {
  services: [
    service({}),
    service({ service_id: "shared-comfy", ownership: "shared" }),
  ],
  sample_interval_ms: 5000,
  stale_after_ms: 15000,
};

const SCOPE: LegacyRunScope = {
  project_id: "project-1",
  run_id: "run-1",
  plan_version: 1,
  template_id: "local-short-film",
  template_version: 1,
  execution_digest: "b70615d5ad4246caac7d0e770022429de5826831b222447e4be7637e4a07ca32",
  input_digest: "a".repeat(64),
  content_type: "short_film",
  style_ref: { id: "style-1", version: 1, sha256: "b".repeat(64) },
  capability_fingerprint: "c".repeat(64),
  allowed_actions: [
    "clip.prepare",
    "snapshot.render",
    "qc.inspect",
    "delivery.package",
    "change.prepare",
    "change.apply",
  ],
  allow_paid: false,
  allow_external_write: false,
  allow_runtime_mutation: false,
};

const WORKFLOW_VERSION: LegacyFixedWorkflowVersion = {
  template_id: "local-short-film",
  template_version: 1,
  execution_digest: "b70615d5ad4246caac7d0e770022429de5826831b222447e4be7637e4a07ca32",
  stage_ids: ["definition", "sample", "first_chapter", "chapters", "cover", "delivery"],
  capability_ids: ["clip.prepare", "snapshot.render", "qc.inspect", "delivery.package"],
  status: "published",
  composition: "fixed_a",
};

function gate(overrides: Partial<RunGate>): RunGate {
  return {
    gate_id: "gate-1",
    kind: "sample",
    state: "pending",
    chapter_id: null,
    review_package_id: null,
    decision_id: null,
    input_digest: "d".repeat(64),
    output_digest: null,
    reuse_of_gate_id: null,
    reason: "waiting_for_decision",
    ...overrides,
  };
}

function run(overrides: Partial<WorkflowRun> = {}): WorkflowRun {
  return {
    project_id: "project-1",
    run_id: "run-1",
    plan_version: 1,
    workflow: WORKFLOW_VERSION,
    scope: SCOPE,
    scope_digest: "e".repeat(64),
    authorization: null,
    state: "running",
    gates: [],
    checkpoint_id: "checkpoint-4",
    observed_at: SAMPLED_AT,
    next_actions: [],
    ...overrides,
  };
}

function node(overrides: Partial<WorkflowNode>): WorkflowNode {
  return {
    node_id: "sample",
    state: "pending",
    reason: "not_started",
    input_refs: [],
    output_refs: [],
    job_id: null,
    attempt: 0,
    dependencies: ["definition"],
    allowed_actions: ["clip.prepare"],
    ...overrides,
  };
}

function workflow(nodes: WorkflowNode[]): Workflow {
  return {
    project_id: "project-1",
    workflow_revision: 4,
    nodes,
    next_actions: [],
  };
}

/** The one line of the run section that carries one fact. */
function fact(key: string): string {
  return document.querySelector(`[data-nl-run-fact="${key}"]`)?.textContent ?? "";
}

function sectionText(): string {
  return document.querySelector("#nl-system-run")?.closest("section")?.textContent ?? "";
}

describe("NL-009 the run status of the system panel", () => {
  it("says the run is waiting for a resource when the read says so", () => {
    render(
      <SystemControlPanel
        health={HEALTH}
        nowMs={NOW_MS}
        open
        run={run({ state: "waiting_resource", gates: [gate({ state: "blocked", reason: "host_resource_exhausted" })] })}
        workflow={workflow([node({ node_id: "sample", state: "pending" })])}
      />,
    );
    expect(fact("state")).toContain("等待资源");
    expect(fact("waiting")).toContain("sample · host_resource_exhausted");
    expect(fact("recovery")).not.toContain("恢复完成");
    expect(sectionText()).not.toContain("已成功");
  });

  it("shows the real failure reason of the current step as still to be handled", () => {
    render(
      <SystemControlPanel
        health={HEALTH}
        nowMs={NOW_MS}
        open
        run={run({ state: "running", next_actions: ["retry_failed_step"] })}
        workflow={workflow([
          node({ node_id: "definition", state: "succeeded", attempt: 1, reason: "attempt_1_succeeded" }),
          node({ node_id: "sample", state: "failed", attempt: 1, reason: "attempt_1_failed", job_id: "job-7" }),
        ])}
      />,
    );
    expect(fact("step")).toContain("样片");
    expect(fact("step")).toContain("失败");
    expect(fact("step-reason")).toContain("attempt_1_failed");
    expect(fact("attempt")).toContain("1");
    expect(fact("recovery")).toContain("失败，待处理");
    expect(sectionText()).not.toContain("恢复完成");
  });

  it("calls a new attempt on the same node a retry in progress and nothing more", () => {
    render(
      <SystemControlPanel
        health={HEALTH}
        nowMs={NOW_MS}
        open
        run={run({ state: "running" })}
        workflow={workflow([
          node({ node_id: "sample", state: "running", attempt: 2, reason: "attempt_2_running", job_id: "job-9" }),
        ])}
      />,
    );
    expect(fact("attempt")).toContain("2");
    expect(fact("recovery")).toContain("重试进行中");
    expect(fact("recovery")).toContain("尚无结果");
    expect(sectionText()).not.toContain("恢复完成");
    expect(sectionText()).not.toContain("已成功");
  });

  it("calls the same node recovered only once the read says the new attempt succeeded", () => {
    render(
      <SystemControlPanel
        health={HEALTH}
        nowMs={NOW_MS}
        open
        run={run({ state: "running" })}
        workflow={workflow([
          node({ node_id: "sample", state: "succeeded", attempt: 2, reason: "attempt_2_succeeded" }),
        ])}
      />,
    );
    expect(fact("attempt")).toContain("2");
    expect(fact("recovery")).toContain("恢复完成");
    expect(fact("recovery")).toContain("第 2 次尝试已成功");
  });

  it("does not let an older success pass for the present once the connection is lost", () => {
    const succeeded = workflow([
      node({ node_id: "sample", state: "succeeded", attempt: 2, reason: "attempt_2_succeeded" }),
    ]);
    const { rerender } = render(
      <SystemControlPanel health={HEALTH} nowMs={NOW_MS} open run={run({ state: "completed" })} workflow={succeeded} />,
    );
    expect(fact("recovery")).toContain("恢复完成");
    rerender(
      <SystemControlPanel
        health={HEALTH}
        nowMs={NOW_MS}
        open
        observationUnavailable
        run={run({ state: "completed" })}
        workflow={succeeded}
      />,
    );
    expect(sectionText()).not.toContain("恢复完成");
    expect(sectionText()).not.toContain("已成功");
    expect(sectionText()).not.toContain("attempt_2_succeeded");
    expect(sectionText()).not.toContain("已完成");
    for (const key of ["state", "waiting", "authorization", "step", "step-reason", "attempt", "recovery"]) {
      expect(fact(key)).toContain("未知（未取得当前状态）");
    }
  });

  it("says unknown when nothing was read back at all", () => {
    render(<SystemControlPanel health={HEALTH} nowMs={NOW_MS} open run={null} workflow={null} />);
    expect(fact("state")).toContain("未知（未读回）");
    expect(fact("step")).toContain("未知（未读回）");
    expect(fact("recovery")).toContain("未知（未读回）");
    expect(sectionText()).not.toContain("恢复完成");
  });

  it("reads the attempt counter as a count and never as a success", () => {
    render(
      <SystemControlPanel
        health={HEALTH}
        nowMs={NOW_MS}
        open
        run={run({ state: "running" })}
        workflow={workflow([
          node({ node_id: "sample", state: "running", attempt: 5, reason: "attempt_5_running" }),
        ])}
      />,
    );
    expect(fact("attempt")).toContain("5");
    expect(sectionText()).not.toContain("已成功");
    expect(sectionText()).not.toContain("恢复完成");
  });

  it("does not turn a visible retry button into a claim that the retry worked", () => {
    const onLocateRetry = vi.fn();
    render(
      <SystemControlPanel
        health={HEALTH}
        nowMs={NOW_MS}
        open
        onLocateRetry={onLocateRetry}
        run={run({ state: "running", next_actions: ["retry_failed_step"] })}
        workflow={workflow([
          node({ node_id: "sample", state: "failed", attempt: 1, reason: "attempt_1_failed" }),
        ])}
      />,
    );
    const button = screen.getByRole("button", { name: "前往重试当前制作" });
    expect(button).toBeTruthy();
    expect(fact("recovery")).toContain("失败，待处理");
    expect(sectionText()).not.toContain("恢复完成");
    fireEvent.click(button);
    expect(onLocateRetry).toHaveBeenCalledOnce();
    // Navigating away to the retry action is not an outcome either.
    expect(fact("recovery")).toContain("失败，待处理");
    expect(sectionText()).not.toContain("恢复完成");
  });

  it("reports the authorization exactly as it was read", () => {
    const { rerender } = render(
      <SystemControlPanel health={HEALTH} nowMs={NOW_MS} open run={run({ authorization: null })} workflow={null} />,
    );
    expect(fact("authorization")).toContain("尚未授权");
    rerender(
      <SystemControlPanel
        health={HEALTH}
        nowMs={NOW_MS}
        open
        run={run({
          authorization: {
            authorization_id: "grant-1",
            scope: SCOPE,
            scope_digest: "e".repeat(64),
            principal_id: "owner",
            decision_id: "decision-1",
            state: "expired",
            issued_at: SAMPLED_AT,
            expires_at: EXPIRES_AT,
            channel: "trusted_ui",
          },
        })}
        workflow={null}
      />,
    );
    expect(fact("authorization")).toContain("已过期");
  });

  it("keeps the shared services read-only while the run facts are shown", () => {
    render(
      <SystemControlPanel
        health={HEALTH}
        nowMs={NOW_MS}
        open
        onClose={vi.fn()}
        actions={{ onCheckService: vi.fn(), onCheckDependencies: vi.fn() }}
        run={run({ state: "waiting_resource" })}
        workflow={workflow([node({ node_id: "sample", state: "pending" })])}
      />,
    );
    const labels = screen.getAllByRole("button").map((button) => button.textContent);
    expect(labels).not.toContain("按需加载");
    expect(labels).not.toContain("预热");
    expect(labels).not.toContain("卸载");
    expect(labels).not.toContain("重启");
    expect(labels.filter((label) => label === "读取最新状态")).toHaveLength(1);
    expect(screen.getByText(/共享 · 只读/)).toBeTruthy();
    expect(fact("state")).toContain("等待资源");
  });

  it("keeps the model configuration apart from its load state", () => {
    render(
      <SystemControlPanel
        health={{
          ...HEALTH,
          services: [
            service({ service_id: "model-cosyvoice3", state: "ready", ownership: "shared", reason: "configuration_verified:cosyvoice3-0.5b" }),
          ],
        }}
        nowMs={NOW_MS}
        open
        run={run({ state: "waiting_resource" })}
        workflow={null}
      />,
    );
    expect(screen.getByText(/配置已验证.*装载状态未上报/)).toBeTruthy();
  });

  it("stays exactly as it was for a caller that passes no run facts", () => {
    render(<SystemControlPanel health={HEALTH} nowMs={NOW_MS} open onClose={vi.fn()} />);
    expect(document.querySelector("#nl-system-run")).toBeNull();
    expect(screen.queryByText("本次制作状态")).toBeNull();
    expect(screen.getByRole("heading", { name: "系统控制" })).toBeTruthy();
  });

  it("names the current step from the read node states alone", () => {
    render(
      <SystemControlPanel
        health={HEALTH}
        nowMs={NOW_MS}
        open
        run={run({ state: "waiting_user", gates: [gate({ state: "pending", reason: "waiting_for_decision" })] })}
        workflow={workflow([
          node({ node_id: "definition", state: "succeeded", attempt: 1, reason: "attempt_1_succeeded" }),
          node({ node_id: "sample", state: "waiting_user", attempt: 1, reason: "attempt_1_waiting_user" }),
          node({ node_id: "first_chapter", state: "pending", reason: "not_started" }),
        ])}
      />,
    );
    expect(fact("state")).toContain("等待你的决定");
    expect(fact("waiting")).toContain("sample · waiting_for_decision");
    expect(fact("step")).toContain("样片");
    expect(fact("step")).toContain("待你决定");
    expect(fact("step-reason")).toContain("attempt_1_waiting_user");
    expect(fact("recovery")).toContain("等待你的决定");
  });

  it("shows the furthest finished step when every read step is done", () => {
    render(
      <SystemControlPanel
        health={HEALTH}
        nowMs={NOW_MS}
        open
        run={run({ state: "completed" })}
        workflow={workflow([
          node({ node_id: "definition", state: "succeeded", attempt: 1, reason: "attempt_1_succeeded" }),
          node({ node_id: "sample", state: "succeeded", attempt: 2, reason: "attempt_2_succeeded" }),
        ])}
      />,
    );
    expect(fact("step")).toContain("样片");
    expect(fact("step")).toContain("已完成");
    expect(fact("recovery")).toContain("恢复完成");
  });

  it("says so when the read holds no step at all", () => {
    render(
      <SystemControlPanel
        health={HEALTH}
        nowMs={NOW_MS}
        open
        run={run({ state: "ready" })}
        workflow={workflow([])}
      />,
    );
    expect(fact("step")).toContain("未读到可显示的步骤");
    expect(fact("recovery")).toContain("未读到可显示的步骤");
    expect(sectionText()).not.toContain("恢复完成");
  });
});
