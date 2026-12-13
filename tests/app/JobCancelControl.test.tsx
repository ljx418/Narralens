// @vitest-environment happy-dom
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { readFileSync } from "node:fs";
import { StrictMode } from "react";
import { afterEach, describe, expect, it } from "vitest";
import {
  JobCancelControl,
  createJobCancelPort,
  describeJobState,
  readJobReceipt,
  selectCancellableJob,
  type JobCancelPort,
} from "../../src/app/observation/JobCancelControl.js";
import { SystemControlPanel } from "../../src/app/system/SystemControlPanel.js";
import type { ExecutionBinding, JobReceipt } from "../../src/contracts/agent-driven-types.js";

const vector = JSON.parse(readFileSync("docs/agent-driven-v1/cp-a0/contract-vectors.json", "utf8"))
  .vectors.find((entry: { id: string }) => entry.id === "definition:JobReceipt:valid").value as JobReceipt;

const PROJECT = "project-a";
const RUN = "run-a";

function binding(over: Partial<ExecutionBinding> = {}): ExecutionBinding {
  return { ...structuredClone(vector.execution!), run_id: RUN, ...over };
}

function job(over: Partial<JobReceipt> & { readonly execution?: ExecutionBinding | null } = {}): JobReceipt {
  const base = structuredClone(vector);
  return { ...base, project_id: PROJECT, job_id: "job-1", state: "running", attempt: 1, execution: binding(), ...over };
}

function port(
  answer: (input: Parameters<JobCancelPort["cancel"]>[0]) => Promise<JobReceipt>,
  options: { readonly read?: (input: Parameters<JobCancelPort["read"]>[0]) => Promise<JobReceipt> } = {},
): JobCancelPort & {
  calls: Parameters<JobCancelPort["cancel"]>[0][];
  reads: Parameters<JobCancelPort["read"]>[0][];
} {
  const calls: Parameters<JobCancelPort["cancel"]>[0][] = [];
  const reads: Parameters<JobCancelPort["read"]>[0][] = [];
  return {
    calls,
    reads,
    cancel: async (input) => { calls.push(input); return answer(input); },
    read: async (input) => {
      reads.push(input);
      // Without a reader there is no answer to read back: the control must keep the
      // Host's own answer and must never present a failed read as a confirmation.
      if (options.read === undefined) throw new Error("JOB_READ_UNAVAILABLE");
      return options.read(input);
    },
  };
}

afterEach(() => cleanup());

describe("selectCancellableJob", () => {
  it("only accepts a job of this project, bound to this run, that is still active", () => {
    expect(selectCancellableJob([job()], PROJECT, RUN)?.job_id).toBe("job-1");
    expect(selectCancellableJob([job({ project_id: "project-b" })], PROJECT, RUN)).toBeNull();
    expect(selectCancellableJob([job({ execution: binding({ run_id: "run-b" }) })], PROJECT, RUN)).toBeNull();
    expect(selectCancellableJob([job({ execution: null })], PROJECT, RUN)).toBeNull();
    for (const state of ["succeeded", "failed", "cancelled", "attention", "completed_after_cancel", "cancel_requested"] as const) {
      expect(selectCancellableJob([job({ state })], PROJECT, RUN)).toBeNull();
    }
    expect(selectCancellableJob(null, PROJECT, RUN)).toBeNull();
    expect(selectCancellableJob([job()], PROJECT, null)).toBeNull();
  });
});

describe("describeJobState", () => {
  it("never presents an attention job as recovered", () => {
    expect(describeJobState("attention")).toContain("人工核对");
    expect(describeJobState("attention")).not.toContain("恢复完成");
    expect(describeJobState("cancel_requested")).toContain("尚未结算");
    expect(describeJobState("completed_after_cancel")).toContain("取消后");
  });
});

describe("JobCancelControl", () => {
  it("offers nothing at all without a port over job.cancel", () => {
    const { container } = render(<JobCancelControl projectId={PROJECT} runId={RUN} jobs={[job()]} />);
    expect(container.innerHTML).toBe("");
  });

  it("says the facts are unknown and offers no write when no job was read back", () => {
    render(<JobCancelControl projectId={PROJECT} runId={RUN} jobs={null} cancel={port(async () => job())} />);
    expect(screen.getByText("未读回作业事实，状态未知。")).toBeTruthy();
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("offers no cancellation for another project, another run, an unbound job or a settled job", () => {
    for (const candidate of [
      job({ project_id: "project-b" }),
      job({ execution: binding({ run_id: "run-b" }) }),
      job({ execution: null }),
      job({ state: "attention" }),
      job({ state: "cancelled" }),
    ]) {
      const view = render(<JobCancelControl projectId={PROJECT} runId={RUN} jobs={[candidate]} cancel={port(async () => job())} />);
      expect(view.queryByRole("button")).toBeNull();
      expect(screen.getByText("本次制作没有可取消的活动作业。")).toBeTruthy();
      view.unmount();
    }
  });

  it("sends exactly the binding that was read and shows the state the Host answered", async () => {
    const answer = port(async () => job({ state: "cancel_requested", attempt: 1 }));
    render(<JobCancelControl projectId={PROJECT} runId={RUN} jobs={[job()]} cancel={answer} />);
    await userEvent.click(screen.getByRole("button", { name: "取消当前作业" }));
    await screen.findByText("Host 对取消请求的答复：取消已记录，尚未结算；结果仍可能到达");
    expect(answer.calls).toHaveLength(1);
    expect(answer.calls[0]!.project_id).toBe(PROJECT);
    expect(answer.calls[0]!.job_id).toBe("job-1");
    expect(answer.calls[0]!.execution).toEqual(binding());
    expect(answer.calls[0]!.meta.idempotency_key).toMatch(/^ui-job-cancel-/);
    // The question is settled for this Job: a second cancellation is not offered from
    // facts that were read before the answer. The same Job may still be read back.
    expect(screen.queryByRole("button", { name: "取消当前作业" })).toBeNull();
    expect(screen.queryByRole("button", { name: "对账该作业状态" })).toBeTruthy();
  });

  it("keeps the original reconciliation meaning when the answer is attention", async () => {
    const answer = port(async () => job({ state: "attention", attempt: 1 }));
    render(<JobCancelControl projectId={PROJECT} runId={RUN} jobs={[job()]} cancel={answer} />);
    await userEvent.click(screen.getByRole("button", { name: "取消当前作业" }));
    await screen.findByText("Host 对取消请求的答复：需要按原对账流程人工核对，未自动恢复");
    expect(screen.queryByText(/恢复完成/)).toBeNull();
  });

  it("never offers a write while the connection is not known to be live", () => {
    render(<JobCancelControl projectId={PROJECT} runId={RUN} jobs={[job()]} cancel={port(async () => job())} unavailable />);
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.getByText("当前连接未确认，不提供取消。")).toBeTruthy();
  });

  it("keeps the same request identity when the result is unknown, and reconciles it on retry", async () => {
    let attempt = 0;
    const answer = port(async () => {
      attempt += 1;
      if (attempt === 1) throw new Error("503");
      return job({ state: "cancel_requested" });
    });
    render(<JobCancelControl projectId={PROJECT} runId={RUN} jobs={[job()]} cancel={answer} />);
    await userEvent.click(screen.getByRole("button", { name: "取消当前作业" }));
    await screen.findByText("取消结果尚未核实，请刷新观察后重试；本次请求标识会保留。");
    await userEvent.click(screen.getByRole("button", { name: "取消当前作业" }));
    await screen.findByText("Host 对取消请求的答复：取消已记录，尚未结算；结果仍可能到达");
    expect(answer.calls).toHaveLength(2);
    expect(answer.calls[1]!.meta.idempotency_key).toBe(answer.calls[0]!.meta.idempotency_key);
    expect(answer.calls[1]!.meta.correlation_id).toBe(answer.calls[0]!.meta.correlation_id);
  });

  it("does not inherit the busy state when the project, the run or the job changes", async () => {
    let release: (() => void) | undefined;
    const gate = new Promise<JobReceipt>((resolve) => { release = () => resolve(job({ state: "cancel_requested" })); });
    const answer = port(() => gate);
    const view = render(<JobCancelControl projectId={PROJECT} runId={RUN} jobs={[job()]} cancel={answer} />);
    await userEvent.click(screen.getByRole("button", { name: "取消当前作业" }));
    expect(screen.getByRole("button", { name: "正在记录取消…" })).toBeTruthy();

    // Another Job of the same project: a different question, not a busy question.
    view.rerender(<JobCancelControl projectId={PROJECT} runId={RUN} jobs={[job({ job_id: "job-2" })]} cancel={answer} />);
    expect((screen.getByRole("button", { name: "取消当前作业" }) as HTMLButtonElement).disabled).toBe(false);

    // Another Run of the same project: the same.
    view.rerender(<JobCancelControl projectId={PROJECT} runId="run-b" jobs={[job({ job_id: "job-2", execution: binding({ run_id: "run-b" }) })]} cancel={answer} />);
    expect((screen.getByRole("button", { name: "取消当前作业" }) as HTMLButtonElement).disabled).toBe(false);

    // Another project: the same.
    view.rerender(<JobCancelControl projectId="project-b" runId={RUN} jobs={[job({ project_id: "project-b", job_id: "job-2" })]} cancel={answer} />);
    expect((screen.getByRole("button", { name: "取消当前作业" }) as HTMLButtonElement).disabled).toBe(false);

    // Another attempt of the same Job: the same.
    view.rerender(<JobCancelControl projectId="project-b" runId={RUN} jobs={[job({ project_id: "project-b", job_id: "job-2", attempt: 2 })]} cancel={answer} />);
    expect((screen.getByRole("button", { name: "取消当前作业" }) as HTMLButtonElement).disabled).toBe(false);
    release!();
  });

  it("keeps the answer of a request that is still in flight when the active list moves on", async () => {
    let release: ((receipt: JobReceipt) => void) | undefined;
    const gate = new Promise<JobReceipt>((resolve) => { release = resolve; });
    const answer = port(() => gate);
    const view = render(<JobCancelControl projectId={PROJECT} runId={RUN} jobs={[job()]} cancel={answer} />);
    await userEvent.click(screen.getByRole("button", { name: "取消当前作业" }));

    // Another Job of the same Run: another question inside the same world. The request
    // that is in flight is not given up.
    view.rerender(<JobCancelControl projectId={PROJECT} runId={RUN} jobs={[job({ job_id: "job-2" })]} cancel={answer} />);
    // The answer arrives late. It belongs to the operation that is still in flight.
    release!(job({ state: "cancelled", job_id: "job-1" }));
    await screen.findByText("Host 对取消请求的答复：已取消");
    // The other Job is still offered for a cancellation of its own.
    expect(screen.getByRole("button", { name: "取消当前作业" })).toBeTruthy();
    expect(answer.calls).toHaveLength(1);
  });

  it("reads the terminal state back with the existing job.read", async () => {
    const answer = port(async () => job({ state: "cancel_requested" }), {
      read: async (input) => job({ job_id: input.job_id, state: "cancelled" }),
    });
    render(<JobCancelControl projectId={PROJECT} runId={RUN} jobs={[job()]} cancel={answer} readBackDelayMs={0} />);
    await userEvent.click(screen.getByRole("button", { name: "取消当前作业" }));
    await screen.findByText("Host 对取消请求的答复：已取消");
    expect(answer.reads).toHaveLength(1);
    expect(answer.reads[0]!.project_id).toBe(PROJECT);
    expect(answer.reads[0]!.job_id).toBe("job-1");
  });

  it("stops the read-back at its bound and keeps an unsettled result unknown", async () => {
    const answer = port(async () => job({ state: "cancel_requested" }), {
      read: async (input) => job({ job_id: input.job_id, state: "cancel_requested" }),
    });
    render(<JobCancelControl projectId={PROJECT} runId={RUN} jobs={[job()]} cancel={answer} readBackAttempts={3} readBackDelayMs={0} />);
    await userEvent.click(screen.getByRole("button", { name: "取消当前作业" }));
    await screen.findByText("Host 对取消请求的答复：取消已记录，尚未结算；结果仍可能到达");
    expect(answer.reads.length).toBeGreaterThan(0);
    expect(answer.reads.length).toBeLessThanOrEqual(3);
  });

  it("starts the next question with a new request identity", async () => {
    const answer = port(async () => job({ state: "cancel_requested" }), {
      read: async (input) => job({ job_id: input.job_id, state: "cancelled" }),
    });
    const view = render(<JobCancelControl projectId={PROJECT} runId={RUN} jobs={[job()]} cancel={answer} readBackDelayMs={0} />);
    await userEvent.click(screen.getByRole("button", { name: "取消当前作业" }));
    await screen.findByText("Host 对取消请求的答复：已取消");
    view.rerender(<JobCancelControl projectId={PROJECT} runId={RUN} jobs={[job({ job_id: "job-2" })]} cancel={answer} readBackDelayMs={0} />);
    await userEvent.click(screen.getByRole("button", { name: "取消当前作业" }));
    await screen.findByText("Host 对取消请求的答复：已取消");
    expect(answer.calls).toHaveLength(2);
    expect(answer.calls[1]!.meta.idempotency_key).not.toBe(answer.calls[0]!.meta.idempotency_key);
    expect(answer.calls[1]!.meta.correlation_id).not.toBe(answer.calls[0]!.meta.correlation_id);
  });

  it("keeps the operation of the first A when the workbench moves to B and back", async () => {
    let releaseFirst: ((receipt: JobReceipt) => void) | undefined;
    const first = new Promise<JobReceipt>((resolve) => { releaseFirst = resolve; });
    const signals: AbortSignal[] = [];
    const answer = port(async (input) => {
      signals.push(input.signal!);
      return first;
    });
    const view = render(<JobCancelControl projectId={PROJECT} runId={RUN} jobs={[job()]} cancel={answer} />);
    await userEvent.click(screen.getByRole("button", { name: "取消当前作业" }));
    expect(answer.calls).toHaveLength(1);

    // B is another Job of the same Run, and A again is the first candidate.
    view.rerender(<JobCancelControl projectId={PROJECT} runId={RUN} jobs={[job({ job_id: "job-2" })]} cancel={answer} />);
    view.rerender(<JobCancelControl projectId={PROJECT} runId={RUN} jobs={[job()]} cancel={answer} />);

    // The same subject again: the same operation is still in flight, and the request
    // identity of that operation is not sent a second time.
    expect((screen.getByRole("button", { name: "正在记录取消…" }) as HTMLButtonElement).disabled).toBe(true);
    expect(answer.calls).toHaveLength(1);
    // The world is the same one, so the request of the first A is not aborted.
    expect(signals[0]?.aborted).toBe(false);

    // The answer of the first A arrives late. It belongs to the first A.
    releaseFirst!(job({ state: "cancelled", job_id: "job-1" }));
    await screen.findByText("Host 对取消请求的答复：已取消");
    expect(answer.calls).toHaveLength(1);
  });

  it("aborts the transport and the wait when the observation ends", async () => {
    let captured: AbortSignal | undefined;
    const answer = port(async (input) => {
      captured = input.signal;
      return job({ state: "cancel_requested" });
    });
    const view = render(<JobCancelControl projectId={PROJECT} runId={RUN} jobs={[job()]} cancel={answer} />);
    await userEvent.click(screen.getByRole("button", { name: "取消当前作业" }));
    await screen.findByText("Host 对取消请求的答复：取消已记录，尚未结算；结果仍可能到达");
    expect(captured?.aborted).toBe(false);
    // The observation ends: the transport and every wait of this instance are aborted.
    view.unmount();
    expect(captured?.aborted).toBe(true);
  });

  it("keeps the known state when the read-back hangs past the wall clock", async () => {
    let readSignal: AbortSignal | undefined;
    const answer = port(async () => job({ state: "cancel_requested" }), {
      read: async (input) => {
        readSignal = input.signal;
        return new Promise<JobReceipt>(() => {});
      },
    });
    render(
      <JobCancelControl
        projectId={PROJECT}
        runId={RUN}
        jobs={[job()]}
        cancel={answer}
        readBackTimeoutMs={200}
        readBackDelayMs={0}
      />,
    );
    await userEvent.click(screen.getByRole("button", { name: "取消当前作业" }));
    await screen.findByText("Host 对取消请求的答复：取消已记录，尚未结算；结果仍可能到达");
    // The read-back of the terminal state is running, and it is bounded.
    await screen.findByText("正在读回该作业的终态…");
    // The wall clock is spent: the hanging read is given up on and its transport aborted.
    await waitFor(() => expect(readSignal?.aborted).toBe(true));
    await waitFor(() => expect(screen.queryByText("正在读回该作业的终态…")).toBeNull());
    // The read never answered: the known state is kept and the Job may be read again.
    expect(answer.reads.length).toBeGreaterThan(0);
    expect(screen.getByRole("button", { name: "对账该作业状态" })).toBeTruthy();
  });

  it("reads the same Job again after the window expired, without cancelling again", async () => {
    let hanging = true;
    const answer = port(async () => job({ state: "cancel_requested" }), {
      read: async (input) => {
        if (hanging) return new Promise<JobReceipt>(() => {});
        return job({ job_id: input.job_id, state: "cancelled" });
      },
    });
    render(
      <JobCancelControl
        projectId={PROJECT}
        runId={RUN}
        jobs={[job()]}
        cancel={answer}
        readBackTimeoutMs={50}
        readBackDelayMs={0}
      />,
    );
    await userEvent.click(screen.getByRole("button", { name: "取消当前作业" }));
    await screen.findByText("Host 对取消请求的答复：取消已记录，尚未结算；结果仍可能到达");
    await waitFor(() => expect(screen.queryByText("正在读回该作业的终态…")).toBeNull());

    // The Job settles after the window was spent: a separate read reconciles it.
    hanging = false;
    await userEvent.click(screen.getByRole("button", { name: "对账该作业状态" }));
    await screen.findByText("Host 对取消请求的答复：已取消");
    // The reconciliation is a read of the same Job: it never cancels it a second time.
    expect(answer.calls).toHaveLength(1);
    expect(answer.reads[answer.reads.length - 1]!.job_id).toBe("job-1");
  });

  it("adopts the settled state the outer observation already carries", async () => {
    const answer = port(async () => job({ state: "cancel_requested" }), {
      read: async (input) => job({ job_id: input.job_id, state: "cancel_requested" }),
    });
    const view = render(
      <JobCancelControl
        projectId={PROJECT}
        runId={RUN}
        jobs={[job()]}
        cancel={answer}
        readBackTimeoutMs={50}
        readBackDelayMs={0}
      />,
    );
    await userEvent.click(screen.getByRole("button", { name: "取消当前作业" }));
    await screen.findByText("Host 对取消请求的答复：取消已记录，尚未结算；结果仍可能到达");

    // The workbench's own poll carries the settled state of the same Job.
    view.rerender(
      <JobCancelControl
        projectId={PROJECT}
        runId={RUN}
        jobs={[job({ state: "completed_after_cancel" })]}
        cancel={answer}
        readBackTimeoutMs={50}
        readBackDelayMs={0}
      />,
    );
    await screen.findByText("Host 对取消请求的答复：取消后结果仍已到达，按原对账语义保留");
    // The adoption is a fact of the outer observation: it is not a new write.
    expect(answer.calls).toHaveLength(1);
  });

  it("gives the first cancellation of a replayed effect a live signal", async () => {
    let captured: AbortSignal | undefined;
    const answer = port(async (input) => {
      captured = input.signal;
      return job({ state: "cancel_requested" });
    });
    // A development build replays the effect: its cleanup must not leave the controller
    // of the next setup aborted.
    render(
      <StrictMode>
        <JobCancelControl projectId={PROJECT} runId={RUN} jobs={[job()]} cancel={answer} />
      </StrictMode>,
    );
    await userEvent.click(screen.getByRole("button", { name: "取消当前作业" }));
    await screen.findByText("Host 对取消请求的答复：取消已记录，尚未结算；结果仍可能到达");
    expect(captured?.aborted).toBe(false);
  });

  it("aborts the transport of a manual reconciliation when its deadline is spent", async () => {
    const signals: AbortSignal[] = [];
    const answer = port(async () => job({ state: "cancel_requested" }), {
      read: async (input) => {
        signals.push(input.signal!);
        return new Promise<JobReceipt>(() => {});
      },
    });
    render(
      <JobCancelControl
        projectId={PROJECT}
        runId={RUN}
        jobs={[job()]}
        cancel={answer}
        readBackTimeoutMs={50}
        readBackDelayMs={0}
      />,
    );
    await userEvent.click(screen.getByRole("button", { name: "取消当前作业" }));
    await screen.findByText("Host 对取消请求的答复：取消已记录，尚未结算；结果仍可能到达");
    await userEvent.click(screen.getByRole("button", { name: "对账该作业状态" }));
    await screen.findByText("对账读取没有拿到答复；已提交的取消请求不受影响，可以稍后再对账。");
    // The wait is over and so is the request: the transport of the manual read is aborted.
    await waitFor(() => expect(signals[signals.length - 1]?.aborted).toBe(true));
  });

  it("keeps the terminal state a manual reconciliation proved when an earlier read answers late", async () => {
    let release: ((receipt: JobReceipt) => void) | undefined;
    const late = new Promise<JobReceipt>((resolve) => { release = resolve; });
    let reads = 0;
    const answer = port(async () => job({ state: "cancel_requested" }), {
      read: async () => {
        reads += 1;
        return reads === 1 ? late : job({ state: "cancelled" });
      },
    });
    render(
      <JobCancelControl
        projectId={PROJECT}
        runId={RUN}
        jobs={[job()]}
        cancel={answer}
        readBackTimeoutMs={2000}
        readBackDelayMs={0}
      />,
    );
    await userEvent.click(screen.getByRole("button", { name: "取消当前作业" }));
    await screen.findByText("正在读回该作业的终态…");
    // The operator reconciles the same Job by hand while the automatic read is still open.
    await userEvent.click(screen.getByRole("button", { name: "对账该作业状态" }));
    await screen.findByText("Host 对取消请求的答复：已取消");
    // The earlier read answers late with the non-terminal state: it does not downgrade it.
    release!(job({ state: "cancel_requested" }));
    await new Promise((resolve) => { setTimeout(resolve, 20); });
    expect(screen.queryByText("Host 对取消请求的答复：取消已记录，尚未结算；结果仍可能到达")).toBeNull();
    expect(screen.getByText("Host 对取消请求的答复：已取消")).toBeTruthy();
  });

  it("gives the one read channel to the newest reconciliation", async () => {
    const signals: AbortSignal[] = [];
    const answer = port(async () => job({ state: "cancel_requested" }), {
      read: async (input) => {
        signals.push(input.signal!);
        return new Promise<JobReceipt>(() => {});
      },
    });
    render(
      <JobCancelControl
        projectId={PROJECT}
        runId={RUN}
        jobs={[job()]}
        cancel={answer}
        readBackTimeoutMs={2000}
        readBackDelayMs={0}
      />,
    );
    await userEvent.click(screen.getByRole("button", { name: "取消当前作业" }));
    await screen.findByText("正在读回该作业的终态…");
    const automatic = signals[signals.length - 1]!;
    // The manual reconciliation takes the channel: the automatic read is released.
    await userEvent.click(screen.getByRole("button", { name: "对账该作业状态" }));
    await waitFor(() => expect(automatic.aborted).toBe(true));
  });

  it("keeps the reconciliation of the submitted Job when the active list moves on", async () => {
    const answer = port(async () => job({ state: "cancel_requested" }), {
      read: async (input) => job({ job_id: input.job_id, state: "cancel_requested" }),
    });
    const view = render(
      <JobCancelControl
        projectId={PROJECT}
        runId={RUN}
        jobs={[job(), job({ job_id: "job-2" })]}
        cancel={answer}
        readBackTimeoutMs={50}
        readBackDelayMs={0}
      />,
    );
    await userEvent.click(screen.getByRole("button", { name: "取消当前作业" }));
    await screen.findByText("Host 对取消请求的答复：取消已记录，尚未结算；结果仍可能到达");
    // The active list moves on: the submitted Job is no longer active, and the next one is.
    view.rerender(
      <JobCancelControl
        projectId={PROJECT}
        runId={RUN}
        jobs={[job({ state: "cancel_requested" }), job({ job_id: "job-2" })]}
        cancel={answer}
        readBackTimeoutMs={50}
        readBackDelayMs={0}
      />,
    );
    // The read-only entry of the submitted Job is still offered, and it reads that Job.
    expect(screen.getByRole("button", { name: "对账该作业状态" })).toBeTruthy();
    expect(screen.getByText("作业 job-1 · 第 1 次尝试 · 取消已记录，尚未结算；结果仍可能到达")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "对账该作业状态" }));
    await waitFor(() => expect(answer.reads[answer.reads.length - 1]!.job_id).toBe("job-1"));
  });

  it("gives the whole automatic round up when a manual reconciliation takes the channel", async () => {
    const signals: AbortSignal[] = [];
    let reads = 0;
    const answer = port(async () => job({ state: "cancel_requested" }), {
      read: async (input) => {
        reads += 1;
        signals.push(input.signal!);
        if (reads === 2) {
          // The manual reconciliation: it waits until its transport is aborted.
          return new Promise<JobReceipt>((_resolve, reject) =>
            input.signal!.addEventListener("abort", () => reject(input.signal!.reason), { once: true }));
        }
        return job({ job_id: input.job_id, state: "cancel_requested" });
      },
    });
    render(
      <JobCancelControl
        projectId={PROJECT}
        runId={RUN}
        jobs={[job()]}
        cancel={answer}
        readBackAttempts={2}
        readBackDelayMs={180}
        readBackTimeoutMs={2000}
      />,
    );
    await userEvent.click(screen.getByRole("button", { name: "取消当前作业" }));
    await waitFor(() => expect(reads).toBe(1));
    // The operator reconciles the same Job by hand while the automatic round waits for
    // its next round.
    await userEvent.click(screen.getByRole("button", { name: "对账该作业状态" }));
    await waitFor(() => expect(reads).toBe(2));
    const manual = signals[signals.length - 1]!;
    // The round that was waiting for its next round must not come back, and it must not
    // take the channel away from the operator's own read.
    await new Promise((resolve) => { setTimeout(resolve, 400); });
    expect(reads).toBe(2);
    expect(manual.aborted).toBe(false);
  });

  it("keeps the settled state the outer observation carried when its list is unavailable", async () => {
    const answer = port(async () => job({ state: "cancel_requested" }), {
      read: async (input) => job({ job_id: input.job_id, state: "cancel_requested" }),
    });
    const view = render(
      <JobCancelControl
        projectId={PROJECT}
        runId={RUN}
        jobs={[job()]}
        cancel={answer}
        readBackTimeoutMs={50}
        readBackDelayMs={0}
      />,
    );
    await userEvent.click(screen.getByRole("button", { name: "取消当前作业" }));
    await screen.findByText("Host 对取消请求的答复：取消已记录，尚未结算；结果仍可能到达");
    // The workbench's own poll carries the settled state of the same Job.
    view.rerender(
      <JobCancelControl
        projectId={PROJECT}
        runId={RUN}
        jobs={[job({ state: "completed_after_cancel" })]}
        cancel={answer}
        readBackTimeoutMs={50}
        readBackDelayMs={0}
      />,
    );
    await screen.findByText("Host 对取消请求的答复：取消后结果仍已到达，按原对账语义保留");
    // The outer list is unavailable for a moment: the settled state does not regress.
    view.rerender(
      <JobCancelControl
        projectId={PROJECT}
        runId={RUN}
        jobs={null}
        cancel={answer}
        readBackTimeoutMs={50}
        readBackDelayMs={0}
      />,
    );
    await new Promise((resolve) => { setTimeout(resolve, 20); });
    expect(screen.getByText("Host 对取消请求的答复：取消后结果仍已到达，按原对账语义保留")).toBeTruthy();
    expect(screen.queryByText("Host 对取消请求的答复：取消已记录，尚未结算；结果仍可能到达")).toBeNull();
  });

  it("tells the reconciliations of two Jobs of the same Run apart", async () => {
    const answer = port(async (input) => job({ job_id: input.job_id, state: "cancel_requested" }), {
      read: async (input) => job({ job_id: input.job_id, state: "cancel_requested" }),
    });
    const view = render(
      <JobCancelControl
        projectId={PROJECT}
        runId={RUN}
        jobs={[job(), job({ job_id: "job-2" })]}
        cancel={answer}
        readBackTimeoutMs={50}
        readBackDelayMs={0}
      />,
    );
    await userEvent.click(screen.getByRole("button", { name: "取消当前作业" }));
    await screen.findByText("Host 对取消请求的答复：取消已记录，尚未结算；结果仍可能到达");
    // The active list moves on: the second Job is the one that is offered now.
    view.rerender(
      <JobCancelControl
        projectId={PROJECT}
        runId={RUN}
        jobs={[job({ state: "cancel_requested" }), job({ job_id: "job-2" })]}
        cancel={answer}
        readBackTimeoutMs={50}
        readBackDelayMs={0}
      />,
    );
    await userEvent.click(screen.getByRole("button", { name: "取消当前作业" }));
    await screen.findByText("Host 对取消请求的答复：取消已记录，尚未结算；结果仍可能到达");
    await waitFor(() => expect(screen.getAllByRole("button", { name: /对账该作业状态/ })).toHaveLength(2));
    const names = screen.getAllByRole("button", { name: /对账该作业状态/ })
      .map((button) => button.textContent ?? "");
    // The operator can say which Job each entry reconciles.
    expect(names[0]).not.toBe(names[1]);
    expect(names[0]).toContain("job-1");
    expect(names[1]).toContain("job-2");
  });

  it("keeps the terminal state of the lease that moved when the outer projection disappears", async () => {
    const answer = port(async () => job({ state: "cancel_requested", attempt: 0 }), {
      read: async (input) => job({ job_id: input.job_id, state: "cancel_requested", attempt: 0 }),
    });
    const view = render(
      <JobCancelControl
        projectId={PROJECT}
        runId={RUN}
        jobs={[job({ state: "queued", attempt: 0 })]}
        cancel={answer}
        readBackAttempts={1}
        readBackTimeoutMs={50}
        readBackDelayMs={0}
      />,
    );
    await userEvent.click(screen.getByRole("button", { name: "取消当前作业" }));
    await screen.findByText("Host 对取消请求的答复：取消已记录，尚未结算；结果仍可能到达");

    // The lease was taken again: the outer projection carries the new lease.
    view.rerender(
      <JobCancelControl
        projectId={PROJECT}
        runId={RUN}
        jobs={[job({ state: "running", attempt: 1 })]}
        cancel={answer}
        readBackAttempts={1}
        readBackTimeoutMs={50}
        readBackDelayMs={0}
      />,
    );
    // The new lease settled: the outer projection carries its terminal state.
    view.rerender(
      <JobCancelControl
        projectId={PROJECT}
        runId={RUN}
        jobs={[job({ state: "completed_after_cancel", attempt: 1 })]}
        cancel={answer}
        readBackAttempts={1}
        readBackTimeoutMs={50}
        readBackDelayMs={0}
      />,
    );
    await screen.findByText("Host 对取消请求的答复：取消后结果仍已到达，按原对账语义保留");

    // The outer projection is unavailable: the terminal state of that lease does not
    // regress into the `cancel_requested` of the lease before it.
    view.rerender(
      <JobCancelControl
        projectId={PROJECT}
        runId={RUN}
        jobs={null}
        cancel={answer}
        readBackAttempts={1}
        readBackTimeoutMs={50}
        readBackDelayMs={0}
      />,
    );
    await new Promise((resolve) => { setTimeout(resolve, 20); });
    expect(screen.getByText("Host 对取消请求的答复：取消后结果仍已到达，按原对账语义保留")).toBeTruthy();
    expect(screen.queryByText("Host 对取消请求的答复：取消已记录，尚未结算；结果仍可能到达")).toBeNull();
  });

  it("refuses a receipt of an older lease of the same Job", async () => {
    let reads = 0;
    const answer = port(async () => job({ state: "cancel_requested", attempt: 1 }), {
      read: async (input) => {
        reads += 1;
        // The read-back answers the lease that moved forward; the reconciliation that
        // follows answers the lease before it.
        return reads === 1
          ? job({ job_id: input.job_id, state: "cancel_requested", attempt: 2 })
          : job({ job_id: input.job_id, state: "cancelled", attempt: 1 });
      },
    });
    render(
      <JobCancelControl
        projectId={PROJECT}
        runId={RUN}
        jobs={[job()]}
        cancel={answer}
        readBackAttempts={1}
        readBackTimeoutMs={50}
        readBackDelayMs={0}
      />,
    );
    await userEvent.click(screen.getByRole("button", { name: "取消当前作业" }));
    await screen.findByText("Host 对取消请求的答复：取消已记录，尚未结算；结果仍可能到达");
    // The lease moved forward: the record follows the latest trustworthy lease.
    await waitFor(() => expect(
      screen.getByText("作业 job-1 · 第 2 次尝试 · 取消已记录，尚未结算；结果仍可能到达"),
    ).toBeTruthy());

    // An older lease of the same Job does not speak for this operation.
    await userEvent.click(screen.getByRole("button", { name: "对账该作业状态" }));
    await new Promise((resolve) => { setTimeout(resolve, 20); });
    expect(screen.queryByText("Host 对取消请求的答复：已取消")).toBeNull();
    expect(screen.getByText("Host 对取消请求的答复：取消已记录，尚未结算；结果仍可能到达")).toBeTruthy();
  });

  it("refuses a receipt of another execution binding of the same Job", async () => {
    const answer = port(async () => job({ state: "cancel_requested", attempt: 1 }), {
      // Another workflow attempt of the same Job is another reservation.
      read: async (input) => job({
        job_id: input.job_id,
        state: "cancelled",
        execution: binding({ attempt: 2 }),
      }),
    });
    render(
      <JobCancelControl
        projectId={PROJECT}
        runId={RUN}
        jobs={[job()]}
        cancel={answer}
        readBackAttempts={1}
        readBackTimeoutMs={50}
        readBackDelayMs={0}
      />,
    );
    await userEvent.click(screen.getByRole("button", { name: "取消当前作业" }));
    await screen.findByText("Host 对取消请求的答复：取消已记录，尚未结算；结果仍可能到达");

    // Another binding does not speak for this operation either.
    await userEvent.click(screen.getByRole("button", { name: "对账该作业状态" }));
    await new Promise((resolve) => { setTimeout(resolve, 20); });
    expect(screen.queryByText("Host 对取消请求的答复：已取消")).toBeNull();
    expect(screen.getByText("Host 对取消请求的答复：取消已记录，尚未结算；结果仍可能到达")).toBeTruthy();
  });

  it("does not let a new lease of the same Job inherit the terminal state of the old one", async () => {
    const answer = port(async () => job({ state: "cancel_requested", attempt: 1 }), {
      read: async (input) => job({ job_id: input.job_id, state: "cancelled", attempt: 1 }),
    });
    const view = render(
      <JobCancelControl
        projectId={PROJECT}
        runId={RUN}
        jobs={[job()]}
        cancel={answer}
        readBackAttempts={1}
        readBackTimeoutMs={50}
        readBackDelayMs={0}
      />,
    );
    await userEvent.click(screen.getByRole("button", { name: "取消当前作业" }));
    await screen.findByText("Host 对取消请求的答复：已取消");

    // The lease was taken again: the outer projection carries the new lease, and the
    // terminal state of the lease before it does not follow into it.
    view.rerender(
      <JobCancelControl
        projectId={PROJECT}
        runId={RUN}
        jobs={[job({ state: "running", attempt: 2 })]}
        cancel={answer}
        readBackAttempts={1}
        readBackTimeoutMs={50}
        readBackDelayMs={0}
      />,
    );
    await waitFor(() => expect(screen.getByText("Host 对取消请求的答复：执行中")).toBeTruthy());
    expect(screen.queryByText("Host 对取消请求的答复：已取消")).toBeNull();
    // The new lease is not settled: the operator may reconcile it again.
    expect(screen.getByRole("button", { name: "对账该作业状态" })).toBeTruthy();
  });
  it("refuses a cancel answer that carries another execution binding of the same Job", async () => {
    const answer = port(
      async () => job({ state: "cancelled", execution: binding({ attempt: 2 }) }),
      {
        read: async (input) => job({
          job_id: input.job_id,
          state: "cancelled",
          execution: binding({ attempt: 2 }),
        }),
      },
    );
    render(
      <JobCancelControl
        projectId={PROJECT}
        runId={RUN}
        jobs={[job()]}
        cancel={answer}
        readBackAttempts={1}
        readBackTimeoutMs={50}
        readBackDelayMs={0}
      />,
    );
    await userEvent.click(screen.getByRole("button", { name: "取消当前作业" }));
    await new Promise((resolve) => { setTimeout(resolve, 20); });
    // The answer does not confirm the binding this operation was made against: it is a
    // fact about another reservation and is not shown as this operation's answer.
    expect(screen.queryByText(/^Host 对取消请求的答复/)).toBeNull();
    expect(screen.queryByText("Host 对取消请求的答复：已取消")).toBeNull();
    // The fact the control knows is still the Job it was asked about.
    expect(screen.getByText("作业 job-1 · 第 1 次尝试 · 执行中")).toBeTruthy();
    // The request identity is kept: the operator may ask again, and the reconciliation
    // entry reads the Job back.
    expect(screen.getByRole("button", { name: "取消当前作业" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "对账该作业状态" })).toBeTruthy();
  });

  it("refuses an outer observation of another execution binding of the same Job", async () => {
    const answer = port(async () => job({ state: "cancel_requested", attempt: 1 }), {
      read: async (input) => job({ job_id: input.job_id, state: "cancel_requested", attempt: 1 }),
    });
    const view = render(
      <JobCancelControl
        projectId={PROJECT}
        runId={RUN}
        jobs={[job()]}
        cancel={answer}
        readBackAttempts={1}
        readBackTimeoutMs={50}
        readBackDelayMs={0}
      />,
    );
    await userEvent.click(screen.getByRole("button", { name: "取消当前作业" }));
    await screen.findByText("Host 对取消请求的答复：取消已记录，尚未结算；结果仍可能到达");

    // The outer observation carries the settled state of another execution binding of
    // the same Job: it is a fact about another reservation.
    view.rerender(
      <JobCancelControl
        projectId={PROJECT}
        runId={RUN}
        jobs={[job({ state: "cancelled", execution: binding({ attempt: 2 }) })]}
        cancel={answer}
        readBackAttempts={1}
        readBackTimeoutMs={50}
        readBackDelayMs={0}
      />,
    );
    await new Promise((resolve) => { setTimeout(resolve, 20); });
    expect(screen.queryByText("Host 对取消请求的答复：已取消")).toBeNull();
    expect(screen.getByText("Host 对取消请求的答复：取消已记录，尚未结算；结果仍可能到达")).toBeTruthy();
  });

  // The four independent probes of the B5 review, kept as they were frozen: each one
  // fails on the implementation that was reviewed and passes on the repaired one.

  it("keeps the observation of the same Job when the lease of that Job moves forward", async () => {
    let release: ((receipt: JobReceipt) => void) | undefined;
    const gate = new Promise<JobReceipt>((resolve) => { release = resolve; });
    const signals: AbortSignal[] = [];
    const answer = port(async (input) => {
      signals.push(input.signal!);
      return gate;
    });
    const view = render(
      <JobCancelControl
        projectId={PROJECT}
        runId={RUN}
        jobs={[job({ state: "queued", attempt: 0 })]}
        cancel={answer}
      />,
    );
    await userEvent.click(screen.getByRole("button", { name: "取消当前作业" }));
    expect(answer.calls).toHaveLength(1);

    // The same Job, the same complete binding, a new lease: the projection moves on.
    view.rerender(
      <JobCancelControl
        projectId={PROJECT}
        runId={RUN}
        jobs={[job({ state: "running", attempt: 1 })]}
        cancel={answer}
      />,
    );
    // The write that is in flight is not aborted, and no second write is offered.
    expect(signals[0]?.aborted).toBe(false);
    expect(screen.queryByRole("button", { name: "取消当前作业" })).toBeNull();
    expect(screen.getByRole("button", { name: "正在记录取消…" })).toBeTruthy();

    // The answer of the write arrives: it belongs to the same operation.
    release!(job({ state: "cancelled", attempt: 1 }));
    await screen.findByText("Host 对取消请求的答复：已取消");
    // The lease that moved forward did not open a second cancellation.
    expect(answer.calls).toHaveLength(1);
    expect(screen.queryByRole("button", { name: "取消当前作业" })).toBeNull();
  });

  it("no longer offers a cancellation once a trustworthy read confirmed it", async () => {
    let calls = 0;
    const answer = port(async () => {
      calls += 1;
      if (calls === 1) throw new Error("503");
      return job({ state: "cancel_requested" });
    }, {
      read: async (input) => job({ job_id: input.job_id, state: "cancel_requested", attempt: 2 }),
    });
    render(
      <JobCancelControl
        projectId={PROJECT}
        runId={RUN}
        jobs={[job({ state: "running", attempt: 1 })]}
        cancel={answer}
        readBackAttempts={1}
        readBackTimeoutMs={50}
        readBackDelayMs={0}
      />,
    );
    await userEvent.click(screen.getByRole("button", { name: "取消当前作业" }));
    await screen.findByText("取消结果尚未核实，请刷新观察后重试；本次请求标识会保留。");
    // The result of the operation is not known: the write may still be sent.
    expect(screen.getByRole("button", { name: "取消当前作业" })).toBeTruthy();

    // The operator reconciles the same Job by hand: the read confirms the cancellation.
    await userEvent.click(screen.getByRole("button", { name: "对账该作业状态" }));
    await screen.findByText("Host 对取消请求的答复：取消已记录，尚未结算；结果仍可能到达");
    // A confirmed cancellation is not cancelled a second time.
    expect(screen.queryByRole("button", { name: "取消当前作业" })).toBeNull();
    expect(answer.calls).toHaveLength(1);
  });

  it("does not take a refused answer as the baseline of the read-back", async () => {
    const answer = port(async () => job({ state: "cancel_requested", execution: binding({ attempt: 2 }) }), {
      // The read answers the binding of the operation: the Job is still running.
      read: async (input) => job({ job_id: input.job_id, state: "running" }),
    });
    render(
      <JobCancelControl
        projectId={PROJECT}
        runId={RUN}
        jobs={[job()]}
        cancel={answer}
        readBackAttempts={1}
        readBackTimeoutMs={50}
        readBackDelayMs={0}
      />,
    );
    await userEvent.click(screen.getByRole("button", { name: "取消当前作业" }));
    // The answer carries another binding: it confirms nothing about this operation and
    // it is not shown as the answer of it.
    await screen.findByText("取消结果尚未核实，请刷新观察后重试；本次请求标识会保留。");
    expect(screen.queryByText("Host 对取消请求的答复：取消已记录，尚未结算；结果仍可能到达")).toBeNull();
    // The read-back reads the Job of the operation, not the Job of the refused answer.
    expect(answer.reads).toHaveLength(1);
    expect(answer.reads[0]!.project_id).toBe(PROJECT);
    expect(answer.reads[0]!.job_id).toBe("job-1");
    // The read said only that the Job is still running: the result stays unknown.
    expect(screen.getByRole("button", { name: "取消当前作业" })).toBeTruthy();
  });

  it("keeps the answer of the read-back that the refused answer did not replace", async () => {
    const answer = port(async () => job({ state: "cancel_requested", execution: binding({ attempt: 2 }) }), {
      // The read answers the binding of the operation: the Job has settled.
      read: async (input) => job({ job_id: input.job_id, state: "cancelled" }),
    });
    render(
      <JobCancelControl
        projectId={PROJECT}
        runId={RUN}
        jobs={[job()]}
        cancel={answer}
        readBackAttempts={1}
        readBackTimeoutMs={50}
        readBackDelayMs={0}
      />,
    );
    await userEvent.click(screen.getByRole("button", { name: "取消当前作业" }));
    // The read-back read the binding of the operation, so its answer speaks for it.
    await screen.findByText("Host 对取消请求的答复：已取消");
    expect(screen.queryByText("Host 对取消请求的答复：取消已记录，尚未结算；结果仍可能到达")).toBeNull();
    expect(answer.reads).toHaveLength(1);
  });

  it("does not let an older lease of the same Job overwrite the newer fact of the same round", async () => {
    let reads = 0;
    const answer = port(async () => job({ state: "cancel_requested", attempt: 1 }), {
      read: async (input) => {
        reads += 1;
        // The round sees the lease that moved forward first and the older lease after.
        return reads === 1
          ? job({ job_id: input.job_id, state: "running", attempt: 2 })
          : job({ job_id: input.job_id, state: "cancelled", attempt: 1 });
      },
    });
    render(
      <JobCancelControl
        projectId={PROJECT}
        runId={RUN}
        jobs={[job()]}
        cancel={answer}
        readBackAttempts={3}
        readBackTimeoutMs={200}
        readBackDelayMs={0}
      />,
    );
    await userEvent.click(screen.getByRole("button", { name: "取消当前作业" }));
    await waitFor(() => expect(reads).toBeGreaterThanOrEqual(2));
    // The lease that moved forward is the newest fact of the round: the older lease
    // never covers it.
    expect(screen.queryByText("Host 对取消请求的答复：已取消")).toBeNull();
    expect(screen.getByText("作业 job-1 · 第 2 次尝试 · 执行中")).toBeTruthy();
  });

  // The B6 review's three remaining interleavings, kept as focused cases: a late
  // failure must not reopen a confirmed cancellation, a read that only says "still
  // running" must not clear the unknown notice, and the lifecycle of the observation
  // belongs to the project/Run domain and not to the candidate that is offered.

  it("keeps a confirmed cancellation when the write that is in flight fails afterwards", async () => {
    let fail: ((error: Error) => void) | undefined;
    const gate = new Promise<JobReceipt>((_resolve, reject) => { fail = reject; });
    const answer = port(async () => gate, {
      read: async (input) => job({ job_id: input.job_id, state: "cancel_requested", attempt: 1 }),
    });
    render(
      <JobCancelControl
        projectId={PROJECT}
        runId={RUN}
        jobs={[job()]}
        cancel={answer}
        readBackAttempts={1}
        readBackTimeoutMs={50}
        readBackDelayMs={0}
      />,
    );
    await userEvent.click(screen.getByRole("button", { name: "取消当前作业" }));
    expect(answer.calls).toHaveLength(1);

    // The operator reconciles the same Job by hand: the read proves the cancellation.
    await userEvent.click(screen.getByRole("button", { name: "对账该作业状态" }));
    await screen.findByText("Host 对取消请求的答复：取消已记录，尚未结算；结果仍可能到达");

    // The write of the operation fails afterwards: the proven fact does not regress.
    fail!(new Error("503"));
    await new Promise((resolve) => { setTimeout(resolve, 20); });
    expect(screen.getByText("Host 对取消请求的答复：取消已记录，尚未结算；结果仍可能到达")).toBeTruthy();
    expect(screen.queryByText("取消结果尚未核实，请刷新观察后重试；本次请求标识会保留。")).toBeNull();
    // One write only, and a confirmed operation is not offered a second write.
    expect(answer.calls).toHaveLength(1);
    expect(screen.queryByRole("button", { name: "取消当前作业" })).toBeNull();
  });

  it("keeps the unknown notice when a read only says the Job is still running", async () => {
    const answer = port(async () => { throw new Error("503"); }, {
      read: async (input) => job({ job_id: input.job_id, state: "running", attempt: 1 }),
    });
    render(
      <JobCancelControl
        projectId={PROJECT}
        runId={RUN}
        jobs={[job()]}
        cancel={answer}
        readBackAttempts={1}
        readBackTimeoutMs={50}
        readBackDelayMs={0}
      />,
    );
    await userEvent.click(screen.getByRole("button", { name: "取消当前作业" }));
    await screen.findByText("取消结果尚未核实，请刷新观察后重试；本次请求标识会保留。");

    // The operator reconciles the same Job: the read only says the Job is still running.
    await userEvent.click(screen.getByRole("button", { name: "对账该作业状态" }));
    await new Promise((resolve) => { setTimeout(resolve, 20); });
    // The result of the operation is still unknown: the notice stays, and the same
    // request identity may be asked again.
    expect(screen.getByText("取消结果尚未核实，请刷新观察后重试；本次请求标识会保留。")).toBeTruthy();
    expect(screen.getByRole("button", { name: "取消当前作业" })).toBeTruthy();
  });

  it("keeps the request of the first Job when the same Run offers another one", async () => {
    let release: ((receipt: JobReceipt) => void) | undefined;
    const gate = new Promise<JobReceipt>((resolve) => { release = resolve; });
    const signals: AbortSignal[] = [];
    const answer = port(async (input) => {
      signals.push(input.signal!);
      return gate;
    });
    const view = render(
      <JobCancelControl projectId={PROJECT} runId={RUN} jobs={[job(), job({ job_id: "job-2" })]} cancel={answer} />,
    );
    await userEvent.click(screen.getByRole("button", { name: "取消当前作业" }));
    expect(answer.calls).toHaveLength(1);

    // The same Run offers another Job first: the world is the same one.
    view.rerender(
      <JobCancelControl
        projectId={PROJECT}
        runId={RUN}
        jobs={[job({ state: "cancel_requested" }), job({ job_id: "job-2" })]}
        cancel={answer}
      />,
    );
    // The request of the first Job is not aborted, and its entry is kept.
    expect(signals[0]?.aborted).toBe(false);
    expect(screen.getByRole("button", { name: /对账该作业状态/ })).toBeTruthy();
    // The other Job is offered for a cancellation of its own.
    expect(screen.getByRole("button", { name: "取消当前作业" })).toBeTruthy();

    // The answer of the first Job arrives: it belongs to its own operation.
    release!(job({ state: "cancelled" }));
    await screen.findByText("Host 对取消请求的答复：已取消");
    expect(answer.calls).toHaveLength(1);
  });

  it("isolates the operations of two Runs of the same project", async () => {
    let release: ((receipt: JobReceipt) => void) | undefined;
    const first = new Promise<JobReceipt>((resolve) => { release = resolve; });
    let call = 0;
    const answer = port(() => {
      call += 1;
      return call === 1 ? first : new Promise<JobReceipt>(() => {});
    });
    const view = render(<JobCancelControl projectId={PROJECT} runId={RUN} jobs={[job()]} cancel={answer} />);
    await userEvent.click(screen.getByRole("button", { name: "取消当前作业" }));

    // Another Run of the same project is another world, and so is the first Run again.
    view.rerender(
      <JobCancelControl
        projectId={PROJECT}
        runId="run-b"
        jobs={[job({ job_id: "job-2", execution: binding({ run_id: "run-b" }) })]}
        cancel={answer}
      />,
    );
    view.rerender(<JobCancelControl projectId={PROJECT} runId={RUN} jobs={[job()]} cancel={answer} />);

    // The second A asks its own question: the request identity of the first one is gone.
    await userEvent.click(screen.getByRole("button", { name: "取消当前作业" }));
    expect(answer.calls).toHaveLength(2);
    expect(answer.calls[1]!.meta.idempotency_key).not.toBe(answer.calls[0]!.meta.idempotency_key);

    // The late answer of the first A belongs to the world that is gone.
    release!(job({ state: "cancelled", job_id: "job-1" }));
    await new Promise((resolve) => { setTimeout(resolve, 20); });
    expect(screen.queryByText("Host 对取消请求的答复：已取消")).toBeNull();
  });

  it("follows the order of the events of one operation without regressing", async () => {
    let fail: ((error: Error) => void) | undefined;
    const gate = new Promise<JobReceipt>((_resolve, reject) => { fail = reject; });
    const answer = port(async () => gate, {
      read: async (input) => job({ job_id: input.job_id, state: "cancel_requested", attempt: 2 }),
    });
    const view = render(
      <JobCancelControl
        projectId={PROJECT}
        runId={RUN}
        jobs={[job({ attempt: 1 })]}
        cancel={answer}
        readBackAttempts={1}
        readBackTimeoutMs={50}
        readBackDelayMs={0}
      />,
    );
    await userEvent.click(screen.getByRole("button", { name: "取消当前作业" }));
    expect(answer.calls).toHaveLength(1);

    // 1 · the lease of the same Job moves forward while the write is in flight.
    view.rerender(
      <JobCancelControl
        projectId={PROJECT}
        runId={RUN}
        jobs={[job({ state: "running", attempt: 2 })]}
        cancel={answer}
        readBackAttempts={1}
        readBackTimeoutMs={50}
        readBackDelayMs={0}
      />,
    );
    // The operation is still in flight: the write waits for its answer.
    expect(screen.getByRole("button", { name: "正在记录取消…" })).toBeTruthy();

    // 2 · a read confirms the cancellation.
    await userEvent.click(screen.getByRole("button", { name: "对账该作业状态" }));
    await screen.findByText("Host 对取消请求的答复：取消已记录，尚未结算；结果仍可能到达");

    // 3 · the write fails late: the confirmed fact does not regress.
    fail!(new Error("503"));
    await new Promise((resolve) => { setTimeout(resolve, 20); });
    expect(screen.getByText("Host 对取消请求的答复：取消已记录，尚未结算；结果仍可能到达")).toBeTruthy();
    expect(screen.queryByText("取消结果尚未核实，请刷新观察后重试；本次请求标识会保留。")).toBeNull();
    expect(screen.queryByRole("button", { name: "取消当前作业" })).toBeNull();
    expect(answer.calls).toHaveLength(1);
  });

  it("does not let the late answer of one Job abort the manual read of another Job of the same Run", async () => {
    const writes: string[] = [];
    const reads: string[] = [];
    const signals = new Map<string, AbortSignal>();
    let releaseWriteA: ((receipt: JobReceipt) => void) | undefined;
    const writeA = new Promise<JobReceipt>((resolve) => { releaseWriteA = resolve; });
    let releaseWriteB: ((receipt: JobReceipt) => void) | undefined;
    const writeB = new Promise<JobReceipt>((resolve) => { releaseWriteB = resolve; });
    let releaseReadB: ((receipt: JobReceipt) => void) | undefined;
    const readB = new Promise<JobReceipt>((resolve) => { releaseReadB = resolve; });
    const answer = port(
      async (input) => {
        writes.push(input.job_id);
        return input.job_id === "job-a" ? writeA : writeB;
      },
      {
        read: async (input) => {
          reads.push(input.job_id);
          signals.set(input.job_id, input.signal!);
          if (input.job_id === "job-b") return readB;
          // The automatic read of the first Job is left open on purpose: this test is
          // about who may interrupt whom, not about what the Host answers.
          return new Promise<JobReceipt>(() => {});
        },
      },
    );
    const view = render(
      <JobCancelControl
        projectId={PROJECT}
        runId={RUN}
        jobs={[job({ job_id: "job-a" }), job({ job_id: "job-b" })]}
        cancel={answer}
        readBackAttempts={1}
        readBackDelayMs={0}
        readBackTimeoutMs={1000}
      />,
    );

    // The first Job of the Run is cancelled: its write stays in flight.
    await userEvent.click(screen.getByRole("button", { name: "取消当前作业" }));
    expect(writes).toEqual(["job-a"]);

    // The same Run now offers the second Job first: the world is the same one.
    view.rerender(
      <JobCancelControl
        projectId={PROJECT}
        runId={RUN}
        jobs={[job({ job_id: "job-a", state: "cancel_requested" }), job({ job_id: "job-b" })]}
        cancel={answer}
        readBackAttempts={1}
        readBackDelayMs={0}
        readBackTimeoutMs={1000}
      />,
    );
    await userEvent.click(screen.getByRole("button", { name: "取消当前作业" }));
    expect(writes).toEqual(["job-a", "job-b"]);

    // The operator reconciles the second Job by hand: that read is in flight.
    await userEvent.click(screen.getByRole("button", { name: "对账该作业状态（作业 job-b）" }));
    await waitFor(() => expect(reads).toEqual(["job-b"]));

    // The late answer of the first Job arrives: it starts the automatic read-back of
    // that Job. It may not take the read of the other Job away from the operator.
    releaseWriteA!(job({ job_id: "job-a", state: "cancel_requested" }));
    await screen.findByText("Host 对取消请求的答复：取消已记录，尚未结算；结果仍可能到达");
    await new Promise((resolve) => { setTimeout(resolve, 30); });
    expect(signals.get("job-b")!.aborted).toBe(false);

    // The manual read of the second Job answers, and its answer is the fact of that Job.
    releaseReadB!(job({ job_id: "job-b", state: "cancelled" }));
    await screen.findByText("Host 对取消请求的答复：已取消");
    expect(screen.getByText("作业 job-b · 第 1 次尝试 · 已取消")).toBeTruthy();

    // The automatic read of the first Job was only deferred: it was not lost.
    await waitFor(() => expect(reads).toContain("job-a"));
  });

  it("does not let the automatic read-back interrupt the operator's read of the same Job", async () => {
    const signals: AbortSignal[] = [];
    let releaseWrite: ((receipt: JobReceipt) => void) | undefined;
    const gate = new Promise<JobReceipt>((resolve) => { releaseWrite = resolve; });
    let releaseRead: ((receipt: JobReceipt) => void) | undefined;
    const manual = new Promise<JobReceipt>((resolve) => { releaseRead = resolve; });
    const answer = port(async () => gate, {
      read: async (input) => {
        signals.push(input.signal!);
        return manual;
      },
    });
    render(
      <JobCancelControl
        projectId={PROJECT}
        runId={RUN}
        jobs={[job()]}
        cancel={answer}
        readBackAttempts={1}
        readBackDelayMs={0}
        readBackTimeoutMs={1000}
      />,
    );
    await userEvent.click(screen.getByRole("button", { name: "取消当前作业" }));

    // The operator reconciles the same Job while the write is still in flight.
    await userEvent.click(screen.getByRole("button", { name: "对账该作业状态" }));
    await waitFor(() => expect(signals).toHaveLength(1));

    // The write answers late: the read-back that the control starts by itself may not
    // take the operator's own read away.
    releaseWrite!(job({ state: "cancel_requested" }));
    await new Promise((resolve) => { setTimeout(resolve, 30); });
    expect(signals[0]!.aborted).toBe(false);

    // The manual read answers, and its answer is the fact of that Job.
    releaseRead!(job({ state: "cancelled" }));
    await screen.findByText("Host 对取消请求的答复：已取消");
  });
});

describe("readJobReceipt", () => {
  it("accepts the contract's own valid JobReceipt vector", () => {
    expect(readJobReceipt(structuredClone(vector)).job_id).toBe(vector.job_id);
  });

  it("refuses anything that is not a Job receipt this control could show", () => {
    const refused: unknown[] = [
      null,
      "receipt",
      [],
      { ...structuredClone(vector), job_id: 7 },
      { ...structuredClone(vector), state: "recovered" },
      { ...structuredClone(vector), attempt: 1.5 },
      { ...structuredClone(vector), next_actions: [1] },
      { ...structuredClone(vector), execution: { run_id: RUN, plan_version: 2 } },
      { ...structuredClone(vector), result_ref: "ref" },
      { ...structuredClone(vector), bootstrap: 3 },
    ];
    for (const value of refused) expect(() => readJobReceipt(value)).toThrow("INVALID_JOB_RECEIPT");
  });
});

describe("createJobCancelPort", () => {
  it("sends the reviewed job.cancel input and refuses an answer for another job", async () => {
    const seen: { surface: string; operation: string; input: unknown }[] = [];
    const transport = {
      call: async (surface: string, operation: string, input: unknown) => {
        seen.push({ surface, operation, input });
        return job({ job_id: "job-other" });
      },
    };
    const p = createJobCancelPort(transport);
    await expect(p.cancel({ project_id: PROJECT, job_id: "job-1", execution: binding(), meta: { idempotency_key: "k", correlation_id: "c" } }))
      .rejects.toThrow("INVALID_JOB_RECEIPT");
    expect(seen).toHaveLength(1);
    expect(seen[0]!.surface).toBe("agent.v1");
    expect(seen[0]!.operation).toBe("job.cancel");
    expect(seen[0]!.input).toEqual({
      meta: { idempotency_key: "k", correlation_id: "c" },
      project_id: PROJECT,
      job_id: "job-1",
      execution: binding(),
    });

    const good = createJobCancelPort({ call: async () => job({ state: "cancel_requested" }) });
    await expect(good.cancel({ project_id: PROJECT, job_id: "job-1", execution: binding(), meta: { idempotency_key: "k", correlation_id: "c" } }))
      .resolves.toMatchObject({ job_id: "job-1", state: "cancel_requested" });
  });

  it("reads the Job's own state back with the existing job.read and refuses another Job's receipt", async () => {
    const seen: { surface: string; operation: string; input: unknown }[] = [];
    const transport = {
      call: async (surface: string, operation: string, input: unknown) => {
        seen.push({ surface, operation, input });
        return job({ state: "cancelled" });
      },
    };
    const p = createJobCancelPort(transport);
    await expect(p.read({ project_id: PROJECT, job_id: "job-1" })).resolves.toMatchObject({ job_id: "job-1", state: "cancelled" });
    expect(seen[0]).toEqual({ surface: "agent.v1", operation: "job.read", input: { project_id: PROJECT, job_id: "job-1" } });

    const foreign = createJobCancelPort({ call: async () => job({ job_id: "job-other" }) });
    await expect(foreign.read({ project_id: PROJECT, job_id: "job-1" })).rejects.toThrow("INVALID_JOB_RECEIPT");
    const elsewhere = createJobCancelPort({ call: async () => job({ project_id: "project-b" }) });
    await expect(elsewhere.read({ project_id: PROJECT, job_id: "job-1" })).rejects.toThrow("INVALID_JOB_RECEIPT");
  });
});

describe("SystemControlPanel", () => {
  it("offers the cancellation only when a caller passes the project, the jobs and the port", () => {
    const withoutFacts = render(
      <SystemControlPanel health={null} nowMs={Date.now()} open run={null} workflow={null} />,
    );
    expect(withoutFacts.queryByRole("button", { name: "取消当前作业" })).toBeNull();
    withoutFacts.unmount();

    const withFacts = render(
      <SystemControlPanel
        health={null}
        nowMs={Date.now()}
        open
        run={null}
        workflow={null}
        projectId={PROJECT}
        jobs={[job()]}
        cancel={port(async () => job({ state: "cancel_requested" }))}
      />,
    );
    // No Run was read back, so there is no legal binding to cancel from.
    expect(withFacts.queryByRole("button", { name: "取消当前作业" })).toBeNull();
    withFacts.unmount();
  });

  it("offers no cancellation while the observation is unavailable", () => {
    render(
      <SystemControlPanel
        health={null}
        nowMs={Date.now()}
        open
        observationUnavailable
        run={null}
        workflow={null}
        projectId={PROJECT}
        jobs={[job()]}
        cancel={port(async () => job({ state: "cancel_requested" }))}
      />,
    );
    expect(screen.queryByRole("button", { name: "取消当前作业" })).toBeNull();
    expect(screen.getByText("当前连接未确认，不提供取消。")).toBeTruthy();
  });
});
