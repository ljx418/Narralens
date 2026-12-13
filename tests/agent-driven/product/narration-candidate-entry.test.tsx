// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { GatewayApiError } from "../../../src/app/m5/GatewayApiClient.js";
import {
  NarrationCandidateEntry,
  narrationWorkUnitId,
  narrationTextDigest,
  normalizeNarrationText,
  isUnknownNarrationOutcome,
  narrationRefusalDetail,
  readNarrationAttemptRecords,
  writeNarrationAttemptRecords,
  NARRATION_ATTEMPT_STORAGE_KEY,
} from "../../../src/app/observation/NarrationCandidateEntry.js";
import type { NarrationCandidate, NarrationCandidateStatus } from "../../../src/app/agent-workbench-client.js";
import { LocalAssetRegistrationPanel } from "../../../src/app/observation/LocalAssetRegistrationPanel.js";

/**
 * The collapsed narration-candidate entry of the material area.
 *
 * These are component cases over fixed answers: they prove which work unit the entry
 * sends, what it does with a pending / ready / refused / uncertain outcome, when it
 * reconciles instead of re-sending, and what it refuses to show. They do not prove that
 * a Host produced a candidate — the service is off by default and no synthesis is run.
 */

const PROJECT = "proj_narration_01";
const OTHER_PROJECT = "proj_narration_02";
const TEXT = "第一段旁白：海面在清晨亮起来。";
const GENERATION = "0123456789abcdef";

function pendingAnswer(key: string, projectId = PROJECT): NarrationCandidate {
  return {
    format: "narralens.narration-candidate@1",
    project_id: projectId,
    work_unit_id: key,
    state: "pending",
    request_sha256: "a".repeat(64),
    replayed_submission: null,
    human_voice_quality_accepted: false,
    candidate: null,
    next_action: "resume_same_work_unit",
  };
}

function readyAnswer(key: string, projectId = PROJECT): NarrationCandidate {
  return {
    format: "narralens.narration-candidate@1",
    project_id: projectId,
    work_unit_id: key,
    state: "ready",
    request_sha256: "a".repeat(64),
    replayed_submission: true,
    human_voice_quality_accepted: false,
    candidate: {
      relative_path: "narralens-narration-candidates/narration-bbb.wav",
      sha256: "b".repeat(64),
      bytes: 96_000,
      duration_seconds: 3.25,
      kind: "audio",
      recording_origin: "synthetic",
    },
    next_action: "confirm_import",
  };
}

function statusAnswer(
  key: string,
  state: NarrationCandidateStatus["state"],
  projectId = PROJECT,
): NarrationCandidateStatus {
  return {
    format: "narralens.narration-candidate-status@1",
    project_id: projectId,
    work_unit_id: key,
    state,
    next_action:
      state === "unrecorded" ? "restart_same_work_unit" : state === "awaiting_receipt" ? "read_again" : "resume_same_work_unit",
    configuration_generation: GENERATION,
  };
}

type Prepare = (workUnitId: string, text: string, signal?: AbortSignal) => Promise<NarrationCandidate>;
type ReadStatus = (workUnitId: string, signal?: AbortSignal) => Promise<NarrationCandidateStatus>;

function renderEntry(overrides: { projectId?: string; commitGeneration?: string } = {}) {
  const prepare = vi.fn<Prepare>();
  const readStatus = vi.fn<ReadStatus>();
  const onGuideToInventory = vi.fn();
  const view = render(
    <NarrationCandidateEntry
      projectId={overrides.projectId ?? PROJECT}
      commitGeneration={overrides.commitGeneration ?? "r1.c1"}
      prepare={prepare}
      readStatus={readStatus}
      onGuideToInventory={onGuideToInventory}
    />,
  );
  const container = view.container;
  return {
    ...view,
    prepare,
    readStatus,
    onGuideToInventory,
    container,
    textarea: () => container.querySelector("#nl-narration-text") as HTMLTextAreaElement,
    generate: () => container.querySelector('button[data-nl-narration-generate="true"]') as HTMLButtonElement,
    resume: () => container.querySelector('button[data-nl-narration-resume="true"]') as HTMLButtonElement | null,
    reread: () => container.querySelector('button[data-nl-narration-reread="true"]') as HTMLButtonElement | null,
    restart: () => container.querySelector('button[data-nl-narration-restart="true"]') as HTMLButtonElement | null,
    resumeRecorded: () =>
      container.querySelector('button[data-nl-narration-resume-recorded="true"]') as HTMLButtonElement | null,
    confirmSuccessor: () =>
      container.querySelector('button[data-nl-narration-confirm-successor="true"]') as HTMLButtonElement | null,
    alert: () => container.querySelector('[role="alert"]'),
    unknown: () => container.querySelector('[data-nl-narration-unknown="true"]'),
    status: () => container.querySelector("[data-nl-narration-status]"),
    ready: () => container.querySelector('[data-nl-narration-ready="true"]'),
    pending: () => container.querySelector('[data-nl-narration-pending="true"]'),
  };
}

async function typeText(entry: ReturnType<typeof renderEntry>, value: string): Promise<void> {
  fireEvent.change(entry.textarea(), { target: { value } });
  await waitFor(() => {
    expect(entry.container.querySelector("[data-nl-narration-work-key]")).toBeTruthy();
  });
}

beforeEach(() => {
  window.localStorage.clear();
});

afterEach(() => {
  cleanup();
});

describe("the narration candidate entry", () => {
  it("is collapsed and derives one stable work key from the normalized request content", async () => {
    const entry = renderEntry();
    expect(entry.container.querySelector("details")?.hasAttribute("open")).toBe(false);

    const key = await narrationWorkUnitId(TEXT);
    // The same sentence — with other line endings and outer blank space — is one request.
    expect(await narrationWorkUnitId(`  ${TEXT}\r\n  `)).toBe(key);
    expect(normalizeNarrationText("  a\r\nb  ")).toBe("a\nb");
    // Another sentence is another request.
    expect(await narrationWorkUnitId(`${TEXT} 另起一句。`)).not.toBe(key);

    await typeText(entry, TEXT);
    expect(entry.container.querySelector("[data-nl-narration-work-key]")?.getAttribute("data-nl-narration-work-key")).toBe(key);
  });

  it("sends only the work unit and the normalized text, and continues the same unit while pending", async () => {
    const entry = renderEntry();
    const key = await narrationWorkUnitId(TEXT);
    entry.prepare.mockResolvedValueOnce(pendingAnswer(key)).mockResolvedValueOnce(readyAnswer(key));

    await typeText(entry, `  ${TEXT}  `);
    fireEvent.click(entry.generate());
    await waitFor(() => { expect(entry.prepare).toHaveBeenCalledTimes(1); });

    const [sentKey, sentText, sentSignal] = entry.prepare.mock.calls[0]!;
    expect(sentKey).toBe(key);
    expect(sentText).toBe(TEXT);
    expect(sentSignal).toBeInstanceOf(AbortSignal);
    expect(entry.prepare.mock.calls[0]!.length).toBe(3);
    // A definite answer needs no reconciliation.
    expect(entry.readStatus).toHaveBeenCalledTimes(0);

    await waitFor(() => { expect(entry.pending()).toBeTruthy(); });
    expect(entry.container.textContent).toContain("不会重复提交");

    fireEvent.click(entry.resume()!);
    await waitFor(() => { expect(entry.prepare).toHaveBeenCalledTimes(2); });
    // The continuation is the SAME work unit and the SAME text — never a second key.
    expect(entry.prepare.mock.calls[1]![0]).toBe(key);
    expect(entry.prepare.mock.calls[1]![1]).toBe(TEXT);

    await waitFor(() => { expect(entry.ready()).toBeTruthy(); });
    expect(entry.pending()).toBeNull();
  });

  it("shows the ready prompt with the measured duration, the synthetic marker and the file name", async () => {
    const entry = renderEntry();
    const key = await narrationWorkUnitId(TEXT);
    entry.prepare.mockResolvedValueOnce(readyAnswer(key));

    await typeText(entry, TEXT);
    fireEvent.click(entry.generate());
    await waitFor(() => { expect(entry.ready()).toBeTruthy(); });

    const text = entry.ready()!.textContent ?? "";
    expect(text).toContain("实测时长 3.25 秒");
    expect(text).toContain("合成标识 synthetic");
    expect(text).toContain("类型 audio");
    expect(text).toContain("narralens-narration-candidates/narration-bbb.wav");
    // A candidate is not adopted and signs no right.
    expect(text).toContain("不会自动采用");
    expect(text).toContain("自行声明来源与许可");
    expect(text).toContain("人工音质未确认");

    fireEvent.click(entry.container.querySelector('button[data-nl-narration-guide="true"]')!);
    expect(entry.onGuideToInventory).toHaveBeenCalledTimes(1);
    // The entry itself never registers anything: it only calls the one prepare method.
    expect(entry.prepare).toHaveBeenCalledTimes(1);
  });

  it("shows an explicit failure, names the Host's safe reason and no candidate", async () => {
    const entry = renderEntry();
    const key = await narrationWorkUnitId(TEXT);
    entry.prepare.mockRejectedValueOnce(
      new GatewayApiError(503, "CAPABILITY_UNAVAILABLE", "[narration_reason=operation_not_configured] 没有配置。"),
    );

    await typeText(entry, TEXT);
    fireEvent.click(entry.generate());
    await waitFor(() => { expect(entry.alert()).toBeTruthy(); });

    expect(entry.alert()!.textContent).toContain("当前服务未开启");
    expect(entry.alert()!.textContent).toContain("CAPABILITY_UNAVAILABLE");
    expect(entry.alert()!.textContent).not.toContain("narration_reason=");
    expect(entry.ready()).toBeNull();
    expect(entry.pending()).toBeNull();
    // A definite refusal produced nothing, so the same work key may be read again.
    expect(entry.readStatus).toHaveBeenCalledTimes(0);

    entry.prepare.mockResolvedValueOnce(readyAnswer(key));
    expect(entry.generate().textContent).toContain("同一工作键");
    fireEvent.click(entry.generate());
    await waitFor(() => { expect(entry.ready()).toBeTruthy(); });
    expect(entry.prepare.mock.calls[1]![0]).toBe(key);
  });

  it("tells a configured-but-unreachable service apart from a service that is not configured", async () => {
    const entry = renderEntry();
    entry.prepare.mockRejectedValueOnce(
      new GatewayApiError(503, "CAPABILITY_UNAVAILABLE", "[narration_reason=service_unreachable] 不可用。"),
    );

    await typeText(entry, TEXT);
    fireEvent.click(entry.generate());
    await waitFor(() => { expect(entry.alert()).toBeTruthy(); });

    expect(entry.alert()!.textContent).toContain("已配置但当前不可用");
    expect(entry.alert()!.textContent).not.toContain("未开启");
    expect(entry.ready()).toBeNull();
  });

  it("offers a Host-minted new attempt only after an explicit confirmation, and keeps the sentence", async () => {
    const entry = renderEntry();
    const key = await narrationWorkUnitId(TEXT);
    const successor = `narration-${"c".repeat(48)}`;
    entry.prepare.mockRejectedValueOnce(
      new GatewayApiError(409, "IDEMPOTENCY_CONFLICT",
        `[narration_reason=recorded_task_terminal][narration_successor=${successor}] 终态。`),
    );

    await typeText(entry, TEXT);
    fireEvent.click(entry.generate());
    await waitFor(() => { expect(entry.alert()).toBeTruthy(); });

    expect(entry.alert()!.textContent).toContain("明确终态");
    expect(entry.confirmSuccessor()).toBeTruthy();
    // Nothing was sent for the successor before the operator confirmed it.
    expect(entry.prepare).toHaveBeenCalledTimes(1);

    entry.prepare.mockResolvedValueOnce(readyAnswer(successor));
    fireEvent.click(entry.confirmSuccessor()!);
    await waitFor(() => { expect(entry.prepare).toHaveBeenCalledTimes(2); });
    expect(entry.prepare.mock.calls[1]![0]).toBe(successor);
    expect(entry.prepare.mock.calls[1]![0]).not.toBe(key);
    // The same sentence, under the key the Host minted — not a suffixed variant of the old key.
    expect(entry.prepare.mock.calls[1]![1]).toBe(TEXT);
    // A successor is adopted only together with a reason that justifies one.
    expect(narrationRefusalDetail(new GatewayApiError(409, "IDEMPOTENCY_CONFLICT",
      `[narration_reason=recorded_task_terminal][narration_successor=${successor}]`)).successor).toBe(successor);
    expect(narrationRefusalDetail(new GatewayApiError(409, "IDEMPOTENCY_CONFLICT",
      `[narration_successor=${successor}]`)).successor).toBeNull();
    expect(narrationRefusalDetail(new Error("plain")).successor).toBeNull();
  });

  it("drops an answer that arrives after the project changed, and clears the draft with it", async () => {
    const entry = renderEntry();
    const key = await narrationWorkUnitId(TEXT);
    let settle: (value: NarrationCandidate) => void = () => undefined;
    entry.prepare.mockReturnValueOnce(new Promise<NarrationCandidate>((resolve) => { settle = resolve; }));

    await typeText(entry, TEXT);
    fireEvent.click(entry.generate());
    await waitFor(() => { expect(entry.prepare).toHaveBeenCalledTimes(1); });

    entry.rerender(
      <NarrationCandidateEntry
        projectId={OTHER_PROJECT}
        commitGeneration="r1.c1"
        prepare={entry.prepare}
        readStatus={entry.readStatus}
        onGuideToInventory={entry.onGuideToInventory}
      />,
    );
    await act(async () => { settle(readyAnswer(key)); });

    expect(entry.ready()).toBeNull();
    expect(entry.pending()).toBeNull();
    expect(entry.alert()).toBeNull();
    // The other project's sentence is not this project's draft.
    expect(entry.textarea().value).toBe("");
    expect(entry.container.querySelector("[data-nl-narration-work-key]")).toBeNull();
  });

  it("drops an answer that arrives after the commit generation moved, and keeps the sentence", async () => {
    const entry = renderEntry();
    const key = await narrationWorkUnitId(TEXT);
    let settle: (value: NarrationCandidate) => void = () => undefined;
    entry.prepare.mockReturnValueOnce(new Promise<NarrationCandidate>((resolve) => { settle = resolve; }));

    await typeText(entry, TEXT);
    fireEvent.click(entry.generate());
    await waitFor(() => { expect(entry.prepare).toHaveBeenCalledTimes(1); });

    entry.rerender(
      <NarrationCandidateEntry
        projectId={PROJECT}
        commitGeneration="r2.c1"
        prepare={entry.prepare}
        readStatus={entry.readStatus}
        onGuideToInventory={entry.onGuideToInventory}
      />,
    );
    await act(async () => { settle(readyAnswer(key)); });

    expect(entry.ready()).toBeNull();
    expect(entry.alert()).toBeNull();
    // Still this project's sentence: only the answers were dropped.
    expect(entry.textarea().value).toBe(TEXT);
  });

  it("reconciles an unknown outcome with the read-only status and restarts the SAME key when nothing was recorded", async () => {
    const entry = renderEntry();
    const key = await narrationWorkUnitId(TEXT);
    entry.prepare.mockRejectedValueOnce(new GatewayApiError(428, "PROVIDER_RESULT_UNKNOWN", "unknown"));
    entry.readStatus.mockResolvedValueOnce(statusAnswer(key, "unrecorded"));

    await typeText(entry, TEXT);
    fireEvent.click(entry.generate());
    await waitFor(() => { expect(entry.readStatus).toHaveBeenCalledTimes(1); });

    // The reconciliation reads the same key and nothing else.
    expect(entry.readStatus.mock.calls[0]![0]).toBe(key);
    expect(entry.unknown()!.textContent).toContain("没有这个工作键的记录");
    expect(entry.status()!.getAttribute("data-nl-narration-status")).toBe("unrecorded");
    expect(entry.ready()).toBeNull();
    // No second prepare happened on its own.
    expect(entry.prepare).toHaveBeenCalledTimes(1);

    entry.prepare.mockResolvedValueOnce(readyAnswer(key));
    fireEvent.click(entry.restart()!);
    await waitFor(() => { expect(entry.prepare).toHaveBeenCalledTimes(2); });
    expect(entry.prepare.mock.calls[1]![0]).toBe(key);
    expect(entry.prepare.mock.calls[1]![1]).toBe(TEXT);
  });

  it("refuses to self-recover while a submission is unaccounted for, and reads the status again on demand", async () => {
    const entry = renderEntry();
    const key = await narrationWorkUnitId(TEXT);
    entry.prepare.mockRejectedValueOnce(new GatewayApiError(428, "PROVIDER_RESULT_UNKNOWN", "unknown"));
    entry.readStatus.mockResolvedValue(statusAnswer(key, "awaiting_receipt"));

    await typeText(entry, TEXT);
    fireEvent.click(entry.generate());
    await waitFor(() => { expect(entry.readStatus).toHaveBeenCalledTimes(1); });

    expect(entry.unknown()!.textContent).toContain("提交结果仍未对账");
    expect(entry.unknown()!.textContent).toContain("不会再次提交");
    expect(entry.status()!.getAttribute("data-nl-narration-status")).toBe("awaiting_receipt");
    expect(entry.restart()).toBeNull();
    expect(entry.resumeRecorded()).toBeNull();

    // Reading the status again is allowed and is the only thing that is allowed.
    fireEvent.click(entry.reread()!);
    await waitFor(() => { expect(entry.readStatus).toHaveBeenCalledTimes(2); });
    expect(entry.prepare).toHaveBeenCalledTimes(1);

    // The SAME sentence is frozen under every key: no second POST, no new key, no backfill.
    fireEvent.click(entry.generate());
    await waitFor(() => { expect(entry.readStatus).toHaveBeenCalledTimes(3); });
    expect(entry.prepare).toHaveBeenCalledTimes(1);
    expect(entry.confirmSuccessor()).toBeNull();

    // A DIFFERENT sentence is a different request, and is not held hostage by this key.
    const otherText = `${TEXT} 另起一句。`;
    const otherKey = await narrationWorkUnitId(otherText);
    entry.prepare.mockResolvedValueOnce(readyAnswer(otherKey));
    fireEvent.change(entry.textarea(), { target: { value: otherText } });
    await waitFor(() => {
      expect(entry.container.querySelector("[data-nl-narration-work-key]")?.getAttribute("data-nl-narration-work-key"))
        .toBe(otherKey);
    });
    fireEvent.click(entry.generate());
    await waitFor(() => { expect(entry.prepare).toHaveBeenCalledTimes(2); });
    expect(entry.prepare.mock.calls[1]![0]).toBe(otherKey);
    expect(entry.prepare.mock.calls[1]![1]).toBe(otherText);
  });

  it("resumes the recorded task of the SAME key and text when the Host holds an accepted task", async () => {
    const entry = renderEntry();
    const key = await narrationWorkUnitId(TEXT);
    entry.prepare.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    entry.readStatus.mockResolvedValueOnce(statusAnswer(key, "accepted"));

    await typeText(entry, TEXT);
    fireEvent.click(entry.generate());
    await waitFor(() => { expect(entry.readStatus).toHaveBeenCalledTimes(1); });

    expect(entry.status()!.getAttribute("data-nl-narration-status")).toBe("accepted");
    expect(entry.unknown()!.textContent).toContain("已记录这个工作键的上游任务");

    entry.prepare.mockResolvedValueOnce(readyAnswer(key));
    fireEvent.click(entry.resumeRecorded()!);
    await waitFor(() => { expect(entry.prepare).toHaveBeenCalledTimes(2); });
    expect(entry.prepare.mock.calls[1]![0]).toBe(key);
    expect(entry.prepare.mock.calls[1]![1]).toBe(TEXT);
  });

  it("treats a late or revoked Gateway answer as uncertain, not as a failure", async () => {
    for (const rejection of [
      new GatewayApiError(401, "UNAUTHORIZED", "expired"),
      new GatewayApiError(409, "NATIVE_SESSION_STALE", "retired"),
      new GatewayApiError(502, "INVALID_RESPONSE", "unreadable"),
    ]) {
      expect(isUnknownNarrationOutcome(rejection)).toBe(true);
      cleanup();
      window.localStorage.clear();
      const entry = renderEntry();
      const key = await narrationWorkUnitId(TEXT);
      entry.prepare.mockRejectedValueOnce(rejection);
      entry.readStatus.mockResolvedValueOnce(statusAnswer(key, "awaiting_receipt"));

      await typeText(entry, TEXT);
      fireEvent.click(entry.generate());
      await waitFor(() => { expect(entry.readStatus).toHaveBeenCalledTimes(1); });

      // Uncertain, so the read-only status was consulted and no definite failure is shown.
      expect(entry.status()!.getAttribute("data-nl-narration-status")).toBe("awaiting_receipt");
      expect(entry.container.querySelector('[data-nl-narration-error="true"]')).toBeNull();
      expect(entry.unknown()).toBeTruthy();
      expect(entry.ready()).toBeNull();
    }
  });

  it("never re-sends a key whose outcome is unknown after a refresh", async () => {
    const first = renderEntry();
    const key = await narrationWorkUnitId(TEXT);
    first.prepare.mockRejectedValueOnce(new GatewayApiError(428, "PROVIDER_RESULT_UNKNOWN", "unknown"));
    first.readStatus.mockResolvedValueOnce(statusAnswer(key, "awaiting_receipt"));

    await typeText(first, TEXT);
    fireEvent.click(first.generate());
    await waitFor(() => { expect(first.readStatus).toHaveBeenCalledTimes(1); });

    first.unmount();
    const second = renderEntry();
    second.prepare.mockResolvedValueOnce(readyAnswer(key));
    second.readStatus.mockResolvedValueOnce(statusAnswer(key, "awaiting_receipt"));
    await typeText(second, TEXT);
    expect(second.generate().textContent).toContain("先只读核对");

    fireEvent.click(second.generate());
    await waitFor(() => { expect(second.readStatus).toHaveBeenCalledTimes(1); });
    expect(second.prepare).toHaveBeenCalledTimes(0);
  });

  it("sends one request for two fast clicks", async () => {
    const entry = renderEntry();
    const key = await narrationWorkUnitId(TEXT);
    entry.prepare.mockResolvedValueOnce(pendingAnswer(key));

    await typeText(entry, TEXT);
    fireEvent.click(entry.generate());
    fireEvent.click(entry.generate());
    fireEvent.click(entry.generate());
    await waitFor(() => { expect(entry.pending()).toBeTruthy(); });
    expect(entry.prepare).toHaveBeenCalledTimes(1);
  });

  it("refuses blank text without sending anything", async () => {
    const entry = renderEntry();
    fireEvent.change(entry.textarea(), { target: { value: "   \n  " } });
    await waitFor(() => {
      expect(entry.container.querySelector("[data-nl-narration-work-key]")).toBeNull();
    });
    expect(entry.generate().disabled).toBe(true);
    fireEvent.click(entry.generate());
    expect(entry.prepare).toHaveBeenCalledTimes(0);
  });

  it("mounts inside the existing material area, and the area is unchanged without it", () => {
    const prepare = vi.fn<Prepare>();
    const readStatus = vi.fn<ReadStatus>();
    const { container } = render(
      <LocalAssetRegistrationPanel
        projectId={PROJECT}
        candidates={[]}
        inventory={[]}
        onRegister={vi.fn()}
        narration={{ projectId: PROJECT, commitGeneration: "r1.c1", prepare, readStatus }}
      />,
    );
    // Inside the material area, next to the candidate list and the inventory.
    const area = container.querySelector(".nl-local-assets");
    expect(area?.querySelector('[data-nl-narration-generate="true"]')).toBeTruthy();
    expect(area?.querySelector(".nl-local-assets-inventory")).toBeTruthy();
    expect(area?.querySelector("details")?.hasAttribute("open")).toBe(false);

    cleanup();
    const without = render(
      <LocalAssetRegistrationPanel projectId={PROJECT} candidates={[]} inventory={[]} onRegister={vi.fn()} />,
    );
    expect(without.container.querySelector('[data-nl-narration-generate="true"]')).toBeNull();
  });

  it("records the key and the request digest before the request leaves, and keeps them across a refresh", async () => {
    const entry = renderEntry();
    const key = await narrationWorkUnitId(TEXT);
    const digest = await narrationTextDigest(TEXT);
    let storedAtSend: ReturnType<typeof readNarrationAttemptRecords> = [];
    entry.prepare.mockImplementationOnce(async () => {
      storedAtSend = readNarrationAttemptRecords(PROJECT);
      throw new TypeError("Failed to fetch");
    });
    entry.readStatus.mockResolvedValue(statusAnswer(key, "awaiting_receipt"));

    await typeText(entry, TEXT);
    fireEvent.click(entry.generate());
    await waitFor(() => { expect(entry.readStatus).toHaveBeenCalledTimes(1); });

    // Written before the request left, not after an answer came back.
    expect(storedAtSend).toEqual([{ work_unit_id: key, text_sha256: digest, awaiting: true }]);
    // Never the text, and never another project's keys.
    const raw = window.localStorage.getItem(NARRATION_ATTEMPT_STORAGE_KEY) ?? "";
    expect(raw).not.toContain(TEXT);
    expect(raw).not.toContain(OTHER_PROJECT);

    // A refresh: the window is gone, the record is not.
    entry.unmount();
    const second = renderEntry();
    second.readStatus.mockResolvedValue(statusAnswer(key, "awaiting_receipt"));
    const row = second.container.querySelector(`[data-nl-narration-attempt="${key}"]`);
    expect(row).toBeTruthy();
    expect(row!.getAttribute("data-nl-narration-attempt-awaiting")).toBe("true");
    expect(second.textarea().value).toBe("");

    // The recorded key is reconciled on its own: no text, no derived key, no POST.
    fireEvent.click(second.container.querySelector(`button[data-nl-narration-reconcile-key="${key}"]`)!);
    await waitFor(() => { expect(second.readStatus).toHaveBeenCalledTimes(1); });
    expect(second.readStatus.mock.calls[0]![0]).toBe(key);
    expect(second.prepare).toHaveBeenCalledTimes(0);
  });

  it("continues a recorded Host successor key with the original sentence, and never invents a key", async () => {
    const successor = `narration-${"e".repeat(48)}`;
    const digest = await narrationTextDigest(TEXT);
    writeNarrationAttemptRecords(PROJECT, [{ work_unit_id: successor, text_sha256: digest, awaiting: false }]);
    const entry = renderEntry();
    entry.readStatus.mockResolvedValue(statusAnswer(successor, "accepted"));
    entry.prepare.mockResolvedValueOnce(readyAnswer(successor));

    // The successor key is not the content key of the sentence, and it is still queryable.
    expect(successor).not.toBe(await narrationWorkUnitId(TEXT));
    fireEvent.click(entry.container.querySelector(`button[data-nl-narration-reconcile-key="${successor}"]`)!);
    await waitFor(() => { expect(entry.readStatus).toHaveBeenCalledTimes(1); });
    expect(entry.readStatus.mock.calls[0]![0]).toBe(successor);

    // Continuing it needs the original sentence — proved by the recorded digest.
    fireEvent.click(entry.container.querySelector(`button[data-nl-narration-continue-key="${successor}"]`)!);
    expect(entry.prepare).toHaveBeenCalledTimes(0);

    await typeText(entry, `  ${TEXT}  `);
    fireEvent.click(entry.container.querySelector(`button[data-nl-narration-continue-key="${successor}"]`)!);
    await waitFor(() => { expect(entry.prepare).toHaveBeenCalledTimes(1); });
    expect(entry.prepare.mock.calls[0]![0]).toBe(successor);
    expect(entry.prepare.mock.calls[0]![1]).toBe(TEXT);
  });

  it("does not adopt a successor that arrives beside a reason which proves nothing", async () => {
    const entry = renderEntry();
    const successor = `narration-${"f".repeat(48)}`;
    for (const reason of ["recorded_request_conflict", "recorded_task_unqueryable", "outcome_unknown"]) {
      cleanup();
      window.localStorage.clear();
      const view = renderEntry();
      view.prepare.mockRejectedValueOnce(new GatewayApiError(409, "IDEMPOTENCY_CONFLICT",
        `[narration_reason=${reason}][narration_successor=${successor}] 拒绝。`));
      view.readStatus.mockResolvedValue(statusAnswer(await narrationWorkUnitId(TEXT), "accepted"));
      await typeText(view, TEXT);
      fireEvent.click(view.generate());
      await waitFor(() => { expect(view.prepare).toHaveBeenCalledTimes(1); });
      expect(view.confirmSuccessor()).toBeNull();
      // Nothing was sent under the key the Host named.
      expect(view.prepare.mock.calls.every((call) => call[0] !== successor)).toBe(true);
    }
  });

  it("treats an answer without a Host reason as uncertain, and a reasoned refusal as answered", async () => {
    const key = await narrationWorkUnitId(TEXT);
    for (const rejection of [
      new GatewayApiError(404, "NOT_FOUND", "gone"),
      new GatewayApiError(503, "CAPABILITY_UNAVAILABLE", "unavailable"),
    ]) {
      cleanup();
      window.localStorage.clear();
      const view = renderEntry();
      view.prepare.mockRejectedValueOnce(rejection);
      view.readStatus.mockResolvedValue(statusAnswer(key, "awaiting_receipt"));
      await typeText(view, TEXT);
      fireEvent.click(view.generate());
      await waitFor(() => { expect(view.readStatus).toHaveBeenCalledTimes(1); });
      // A revocation or a route answer can arrive after the Host already acted.
      expect(readNarrationAttemptRecords(PROJECT)).toEqual([
        { work_unit_id: key, text_sha256: await narrationTextDigest(TEXT), awaiting: true },
      ]);
    }

    cleanup();
    window.localStorage.clear();
    const view = renderEntry();
    view.prepare.mockRejectedValueOnce(new GatewayApiError(503, "CAPABILITY_UNAVAILABLE",
      "[narration_reason=recorded_task_unqueryable] 查不到。"));
    await typeText(view, TEXT);
    fireEvent.click(view.generate());
    await waitFor(() => { expect(view.alert()).toBeTruthy(); });
    // A structured Host refusal is an answer: nothing is left unaccounted for.
    expect(view.readStatus).toHaveBeenCalledTimes(0);
    expect(readNarrationAttemptRecords(PROJECT)[0]!.awaiting).toBe(false);
    expect(view.alert()!.textContent).toContain("当前未取得候选");
  });
});
