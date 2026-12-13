// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { AgentWorkbenchClient } from "../../../src/app/agent-workbench-client.js";
import type { GatewayApiClient } from "../../../src/app/m5/GatewayApiClient.js";
import { DeliveryCard } from "../../../src/app/observation/DeliveryCard.js";
import { buildDelivery, buildDeliveryManifest } from "../../../src/host/delivery/manifest.js";
import type { Delivery, DeliveryManifest } from "../../../src/contracts/agent-driven-types.js";
import { renderSpec } from "../media/support.js";

/**
 * The delivery card's note download.
 *
 * The card sends the Job id and nothing else, offers the control only for a ready
 * delivery, and drops an answer that arrives after the Job changed.
 */

const PROJECT = "proj_media_01";
const JOB = "job_media_01";

const MANIFEST: DeliveryManifest = buildDeliveryManifest({
  delivery_id: "d_0123456789abcdef0123456789abcdef",
  project_id: PROJECT,
  snapshot_id: "snap_media_01",
  source_digest: "a".repeat(64),
  render_spec: renderSpec(),
  render_config_digest: "c".repeat(64),
  attempt: 1,
  media_ref: { id: "d_media", version: 1, sha256: "d".repeat(64) },
  ffprobe_ref: { id: "d_ffprobe", version: 1, sha256: "e".repeat(64) },
  full_decode_ref: { id: "d_decode", version: 1, sha256: "f".repeat(64) },
  supplement_refs: [],
  qc: [{ id: "media_container", status: "pass", reason: "the container is mp4", evidence_ref: null }],
  published_at: "2026-11-09T10:00:00.000Z",
  download_ref: "dl_0123456789abcdef0123456789abcdef",
});

function deliveryOf(state: Delivery["state"]): Delivery {
  return buildDelivery({
    project_id: PROJECT,
    snapshot_id: "snap_media_01",
    job_id: JOB,
    state,
    artifact_ref: state === "ready" ? MANIFEST.media_ref : null,
    qc: state === "ready" ? "passed" : "pending",
    download_ref: state === "ready" ? MANIFEST.download_ref : null,
    manifest: state === "ready" ? MANIFEST : null,
  });
}

const NOTE = {
  format: "narralens.delivery-handoff-note@1" as const,
  project_id: PROJECT,
  job_id: JOB,
  snapshot_id: "snap_media_01",
  delivery_id: MANIFEST.delivery_id,
  filename: `delivery-handoff-${JOB}.md`,
  markdown: "# 交付说明\n\n## 可取得的附件\n",
  handoff_digest: "b".repeat(64),
};

interface Sent { readonly surface: string; readonly operation: string; readonly input: unknown }

function clientOf(
  sent: Sent[],
  answers: { readonly delivery?: Delivery; readonly note?: unknown; readonly fail?: Error },
  pending?: { release: () => void },
): AgentWorkbenchClient {
  return new AgentWorkbenchClient({
    call: async (surface, operation, input) => {
      sent.push({ surface, operation, input });
      if (operation === "delivery.read") return answers.delivery ?? deliveryOf("ready");
      if (answers.fail) throw answers.fail;
      if (pending) await new Promise<void>((done) => { pending.release = done; });
      return answers.note ?? NOTE;
    },
  }, PROJECT);
}

const api = {} as GatewayApiClient;

function stubDownload() {
  const created: Blob[] = [];
  const names: string[] = [];
  vi.spyOn(URL, "createObjectURL").mockImplementation((blob: Blob | MediaSource) => {
    created.push(blob as Blob);
    return "blob:note";
  });
  vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => undefined);
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
    names.push(this.download);
  });
  return { created, names };
}

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe("the delivery card's note download", () => {
  it("offers no control until the delivery is ready", async () => {
    const sent: Sent[] = [];
    render(<DeliveryCard client={clientOf(sent, { delivery: deliveryOf("preparing") })} api={api} jobId={JOB} />);
    await waitFor(() => expect(screen.getByRole("status").textContent).toContain("正在导出与质检"));
    expect(screen.queryByRole("button", { name: /下载交付说明/ })).toBeNull();
  });

  it("sends the Job id and nothing else, and downloads the note as Markdown", async () => {
    const sent: Sent[] = [];
    const download = stubDownload();
    render(<DeliveryCard client={clientOf(sent, {})} api={api} jobId={JOB} />);
    const button = await screen.findByRole("button", { name: "下载交付说明" });
    await act(async () => { fireEvent.click(button); });
    await waitFor(() => expect(download.created).toHaveLength(1));
    const call = sent.find((entry) => entry.operation === "delivery.handoff.read")!;
    expect(call.surface).toBe("workbench.v1");
    expect(call.input).toEqual({ job_id: JOB });
    expect(download.names).toEqual([`delivery-handoff-${JOB}.md`]);
    expect(download.created[0]!.type).toBe("text/markdown;charset=utf-8");
    expect(await download.created[0]!.text()).toBe(NOTE.markdown);
  });

  it("says what went wrong and downloads nothing when the Host refuses", async () => {
    const download = stubDownload();
    render(<DeliveryCard client={clientOf([], { fail: new Error("NOT_FOUND") })} api={api} jobId={JOB} />);
    const button = await screen.findByRole("button", { name: "下载交付说明" });
    await act(async () => { fireEvent.click(button); });
    await waitFor(() => expect(screen.getByRole("alert").textContent).toBe("NOT_FOUND"));
    expect(download.created).toHaveLength(0);
  });

  it("drops an answer that arrives after the Job changed", async () => {
    const download = stubDownload();
    const pending: { release: () => void } = { release: () => undefined };
    const first = clientOf([], {}, pending);
    const { rerender } = render(<DeliveryCard client={first} api={api} jobId={JOB} />);
    const button = await screen.findByRole("button", { name: "下载交付说明" });
    await act(async () => { fireEvent.click(button); });
    rerender(<DeliveryCard client={clientOf([], { delivery: deliveryOf("ready") })} api={api} jobId="job_media_02" />);
    await act(async () => { pending.release(); });
    expect(download.created).toHaveLength(0);
    expect(screen.queryByRole("alert")).toBeNull();
  });
});
