// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { AgentWorkbenchClient } from "../../../src/app/agent-workbench-client.js";
import type { GatewayApiClient } from "../../../src/app/m5/GatewayApiClient.js";
import { DeliveryCard } from "../../../src/app/observation/DeliveryCard.js";
import { buildDelivery, buildDeliveryManifest } from "../../../src/host/delivery/manifest.js";
import type { Delivery, DeliveryManifest } from "../../../src/contracts/agent-driven-types.js";
import { attachmentTooLargeText } from "../../../src/contracts/delivery-attachment-limit.js";
import { sha256Of } from "../media/support.js";

/**
 * The digest is a seam the test can hold.
 *
 * The card hashes the bytes it fetched before it saves anything, and the window
 * between the fetch and the save is the window in which the delivery can move on.
 */
const digestGate = vi.hoisted(() => ({ open: true, waiters: [] as Array<() => void> }));

vi.mock("../../../src/app/m5/GatewayApiClient.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../../src/app/m5/GatewayApiClient.js")>();
  return {
    ...actual,
    sha256Hex: async (bytes: Uint8Array): Promise<string> => {
      if (!digestGate.open) await new Promise<void>((resolve) => { digestGate.waiters.push(resolve); });
      return await actual.sha256Hex(bytes);
    },
  };
});

/**
 * The delivery card's attachments.
 *
 * The card sends the Job id and the attachment id and nothing else, fetches the bytes
 * under the reference the Host gave, and checks the length and the digest against the
 * record before it saves anything. A file whose bytes do not match the record is not
 * saved at all.
 */

const PROJECT = "proj_media_01";
const JOB = "job_media_01";
const SUPPLEMENT_ZERO = "d_0123456789abcdef0123456789abcdef_sup0";
const SUPPLEMENT_ONE = "d_0123456789abcdef0123456789abcdef_sup1";
const SUBTITLES = "1\n00:00:00,000 --> 00:00:02,000\nhello\n";
const RIGHTS = "licence text";

const MANIFEST: DeliveryManifest = buildDeliveryManifest({
  delivery_id: "d_0123456789abcdef0123456789abcdef",
  project_id: PROJECT,
  snapshot_id: "snap_media_01",
  source_digest: "a".repeat(64),
  render_spec: {
    engine_id: "openfilm",
    engine_version: "openfilm@0.1.7",
    config_digest: "0".repeat(64),
    width: 1920,
    height: 1080,
    fps_numerator: 30,
    fps_denominator: 1,
    container: "mp4",
    video_codec: "h264",
    audio_codec: "aac",
  },
  render_config_digest: "c".repeat(64),
  attempt: 1,
  media_ref: { id: "d_media", version: 1, sha256: "d".repeat(64) },
  ffprobe_ref: { id: "d_ffprobe", version: 1, sha256: "e".repeat(64) },
  full_decode_ref: { id: "d_decode", version: 1, sha256: "f".repeat(64) },
  supplement_refs: [
    { id: SUPPLEMENT_ZERO, version: 1, sha256: sha256Of(SUBTITLES) },
    { id: SUPPLEMENT_ONE, version: 1, sha256: sha256Of(RIGHTS) },
  ],
  qc: [{ id: "media_container", status: "pass", reason: "the container is mp4", evidence_ref: null }],
  published_at: "2026-11-09T10:00:00.000Z",
  download_ref: "dl_0123456789abcdef0123456789abcdef",
});

function deliveryOf(state: Delivery["state"], jobId: string = JOB): Delivery {
  return buildDelivery({
    project_id: PROJECT,
    snapshot_id: "snap_media_01",
    job_id: jobId,
    state,
    artifact_ref: state === "ready" ? MANIFEST.media_ref : null,
    qc: state === "ready" ? "passed" : "pending",
    download_ref: state === "ready" ? MANIFEST.download_ref : null,
    manifest: state === "ready" ? MANIFEST : null,
  });
}

/** The descriptor the Host answers with. */
function descriptorOf(attachment_id: string, name: string, content_type: string, body: string, role: string | null = null) {
  return {
    format: "narralens.delivery-attachment-descriptor@1" as const,
    project_id: PROJECT,
    job_id: JOB,
    attachment_id,
    ref: `att_${Buffer.from(`${JOB}\u0000${attachment_id}`, "utf8").toString("base64url")}`,
    name,
    content_type,
    bytes: Buffer.byteLength(body),
    sha256: sha256Of(body),
    role,
    delivery_id: MANIFEST.delivery_id,
    snapshot_id: MANIFEST.snapshot_id,
  };
}

const DESCRIPTORS: Record<string, ReturnType<typeof descriptorOf>> = {
  [SUPPLEMENT_ZERO]: descriptorOf(SUPPLEMENT_ZERO, "supplement_0.vtt", "text/vtt", SUBTITLES),
  [SUPPLEMENT_ONE]: descriptorOf(SUPPLEMENT_ONE, "supplement_1.txt", "text/plain; charset=utf-8", RIGHTS),
};

interface Sent { readonly surface: string; readonly operation: string; readonly input: unknown }

function clientOf(sent: Sent[], answers: {
  readonly delivery?: Delivery;
  readonly fail?: Error;
  /** The delivery of each Job, when the delivery of a Job is not the default one. */
  readonly deliveries?: Record<string, Delivery>;
  /** The descriptor of an attachment, when it is not the default one. */
  readonly descriptors?: Record<string, unknown>;
}): AgentWorkbenchClient {
  return new AgentWorkbenchClient({
    call: async (surface, operation, input) => {
      sent.push({ surface, operation, input });
      if (operation === "delivery.read") {
        const job = (input as { readonly job_id: string }).job_id;
        return answers.deliveries?.[job] ?? answers.delivery ?? deliveryOf("ready");
      }
      if (answers.fail) throw answers.fail;
      if (operation === "delivery.attachment.describe") {
        const record = input as { attachment_id: string };
        const descriptor = answers.descriptors?.[record.attachment_id] ?? DESCRIPTORS[record.attachment_id];
        if (descriptor === undefined) throw new Error("NOT_FOUND");
        return descriptor;
      }
      throw new Error(`UNEXPECTED:${operation}`);
    },
  }, PROJECT);
}

/** The media alias, answered with the bytes the reference names. */
function apiOf(bodies: Record<string, string>, over: { readonly etag?: string; readonly contentType?: string } = {}): GatewayApiClient {
  return {
    async reviewMedia(ref: string) {
      const body = bodies[ref];
      if (body === undefined) throw new Error("NOT_FOUND");
      return {
        bytes: new Uint8Array(Buffer.from(body, "utf8")),
        etag: over.etag ?? `"${sha256Of(body)}"`,
        contentType: over.contentType ?? "text/vtt",
      };
    },
  } as unknown as GatewayApiClient;
}

function stubDownload() {
  const created: Blob[] = [];
  const names: string[] = [];
  vi.spyOn(URL, "createObjectURL").mockImplementation((blob: Blob | MediaSource) => {
    created.push(blob as Blob);
    return "blob:attachment";
  });
  vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => undefined);
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
    names.push(this.download);
  });
  return { created, names };
}

afterEach(() => { cleanup(); vi.restoreAllMocks(); digestGate.open = true; digestGate.waiters.length = 0; });

describe("the delivery card's attachments", () => {
  it("offers no attachment until the delivery is ready", async () => {
    const sent: Sent[] = [];
    render(<DeliveryCard client={clientOf(sent, { delivery: deliveryOf("preparing") })} api={apiOf({})} jobId={JOB} />);
    await waitFor(() => expect(screen.getByRole("status").textContent).toContain("正在导出与质检"));
    expect(screen.queryByRole("button", { name: /附件 1/ })).toBeNull();
  });

  it("sends the Job id and the attachment id and nothing else", async () => {
    const sent: Sent[] = [];
    const download = stubDownload();
    const descriptor = DESCRIPTORS[SUPPLEMENT_ZERO]!;
    render(
      <DeliveryCard
        client={clientOf(sent, {})}
        api={apiOf({ [descriptor.ref]: SUBTITLES })}
        jobId={JOB}
      />,
    );
    const button = await screen.findByRole("button", { name: "附件 1" });
    await act(async () => { fireEvent.click(button); });
    await waitFor(() => expect(download.created).toHaveLength(1));

    const call = sent.find((entry) => entry.operation === "delivery.attachment.describe")!;
    expect(call.surface).toBe("workbench.v1");
    expect(call.input).toEqual({ job_id: JOB, attachment_id: SUPPLEMENT_ZERO });
    // The file name and the type came from the Host's record, not from the browser.
    expect(download.names).toEqual(["supplement_0.vtt"]);
    expect(download.created[0]!.type).toBe("text/vtt");
    expect(await download.created[0]!.text()).toBe(SUBTITLES);
  });

  it("fetches the bytes under the reference the Host gave", async () => {
    const sent: Sent[] = [];
    const download = stubDownload();
    const descriptor = DESCRIPTORS[SUPPLEMENT_ONE]!;
    const asked: string[] = [];
    const api = {
      async reviewMedia(ref: string) {
        asked.push(ref);
        return {
          bytes: new Uint8Array(Buffer.from(RIGHTS, "utf8")),
          etag: `"${sha256Of(RIGHTS)}"`,
          contentType: "text/plain",
        };
      },
    } as unknown as GatewayApiClient;
    render(<DeliveryCard client={clientOf(sent, {})} api={api} jobId={JOB} />);
    const button = await screen.findByRole("button", { name: "附件 2" });
    await act(async () => { fireEvent.click(button); });
    await waitFor(() => expect(download.created).toHaveLength(1));
    expect(asked).toEqual([descriptor.ref]);
  });

  it("saves nothing when the bytes are not the bytes the record names", async () => {
    const sent: Sent[] = [];
    const download = stubDownload();
    const descriptor = DESCRIPTORS[SUPPLEMENT_ZERO]!;
    render(
      <DeliveryCard
        client={clientOf(sent, {})}
        api={apiOf({ [descriptor.ref]: SUBTITLES.replace("hello", "world") })}
        jobId={JOB}
      />,
    );
    const button = await screen.findByRole("button", { name: "附件 1" });
    await act(async () => { fireEvent.click(button); });
    await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("附件字节与交付记录不一致"));
    expect(download.created).toHaveLength(0);
    expect(download.names).toEqual([]);
  });

  it("saves nothing when the length is not the length the record names", async () => {
    const sent: Sent[] = [];
    const download = stubDownload();
    const descriptor = DESCRIPTORS[SUPPLEMENT_ZERO]!;
    render(
      <DeliveryCard
        client={clientOf(sent, {})}
        api={apiOf({ [descriptor.ref]: SUBTITLES.slice(0, 10) })}
        jobId={JOB}
      />,
    );
    const button = await screen.findByRole("button", { name: "附件 1" });
    await act(async () => { fireEvent.click(button); });
    await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("附件长度与交付记录不一致"));
    expect(download.created).toHaveLength(0);
  });

  it("says what went wrong and downloads nothing when the Host refuses", async () => {
    const sent: Sent[] = [];
    const download = stubDownload();
    render(
      <DeliveryCard
        client={clientOf(sent, { fail: new Error("NOT_FOUND") })}
        api={apiOf({})}
        jobId={JOB}
      />,
    );
    const button = await screen.findByRole("button", { name: "附件 1" });
    await act(async () => { fireEvent.click(button); });
    await waitFor(() => expect(screen.getByRole("alert").textContent).toBe("NOT_FOUND"));
    expect(download.created).toHaveLength(0);
  });

  it("calls an attachment a generic attachment and never a cover", async () => {
    const sent: Sent[] = [];
    const download = stubDownload();
    const descriptor = DESCRIPTORS[SUPPLEMENT_ZERO]!;
    render(
      <DeliveryCard
        client={clientOf(sent, {})}
        api={apiOf({ [descriptor.ref]: SUBTITLES })}
        jobId={JOB}
      />,
    );
    const button = await screen.findByRole("button", { name: "附件 1" });
    expect(button.textContent).not.toContain("封面");
    expect(button.textContent).not.toContain("字幕");
    await act(async () => { fireEvent.click(button); });
    await waitFor(() => expect(download.created).toHaveLength(1));
    // The package records no role, so none is shown. The name is the package's own.
    expect(document.body.textContent).not.toContain("封面");
    expect(screen.getByText(/supplement_0\.vtt/)).toBeTruthy();
  });

  it("saves nothing when the Job changed while the bytes were being digested", async () => {
    const sent: Sent[] = [];
    const download = stubDownload();
    const descriptor = DESCRIPTORS[SUPPLEMENT_ZERO]!;
    const otherJob = "job_media_02";
    const client = clientOf(sent, {
      deliveries: { [JOB]: deliveryOf("ready"), [otherJob]: deliveryOf("ready", otherJob) },
    });
    const { rerender } = render(
      <DeliveryCard client={client} api={apiOf({ [descriptor.ref]: SUBTITLES })} jobId={JOB} />,
    );
    const button = await screen.findByRole("button", { name: "附件 1" });

    // The bytes are fetched and the digest of them is held.
    digestGate.open = false;
    await act(async () => { fireEvent.click(button); });
    await waitFor(() => expect(digestGate.waiters.length).toBeGreaterThan(0));

    // The Job changes under the digest.
    await act(async () => { rerender(<DeliveryCard client={client} api={apiOf({ [descriptor.ref]: SUBTITLES })} jobId={otherJob} />); });
    // And the digest finishes.
    digestGate.open = true;
    await act(async () => { digestGate.waiters.splice(0).forEach((release) => release()); });
    await waitFor(() => expect(digestGate.waiters).toHaveLength(0));

    // The file of the delivery that is no longer on screen is not saved.
    expect(download.created).toHaveLength(0);
    expect(download.names).toEqual([]);
  });

  it("saves nothing when the descriptor is not the slot of the manifest that is observed", async () => {
    const sent: Sent[] = [];
    const download = stubDownload();
    const descriptor = DESCRIPTORS[SUPPLEMENT_ZERO]!;
    // The delivery describes another file under the same id: the id is the same and
    // the digest is not the one the descriptor carries.
    const manifest: DeliveryManifest = {
      ...MANIFEST,
      supplement_refs: MANIFEST.supplement_refs.map((row, index) => (index === 0 ? { ...row, sha256: "b".repeat(64) } : row)),
    };
    const delivery: Delivery = { ...deliveryOf("ready"), manifest };
    render(
      <DeliveryCard
        client={clientOf(sent, { delivery })}
        api={apiOf({ [descriptor.ref]: SUBTITLES })}
        jobId={JOB}
      />,
    );
    const button = await screen.findByRole("button", { name: "附件 1" });
    await act(async () => { fireEvent.click(button); });
    // The button is idle again: the read is over.
    await waitFor(() => expect(screen.getByRole("button", { name: "附件 1" })).toBeTruthy());

    expect(download.created).toHaveLength(0);
    expect(download.names).toEqual([]);
  });

  it("says what the note says about a file that is beyond the bound, and asks for no bytes", async () => {
    const sent: Sent[] = [];
    const download = stubDownload();
    const descriptor = DESCRIPTORS[SUPPLEMENT_ZERO]!;
    const asked: string[] = [];
    const api = {
      async reviewMedia(ref: string) {
        asked.push(ref);
        return {
          bytes: new Uint8Array(Buffer.from(SUBTITLES, "utf8")),
          etag: `"${sha256Of(SUBTITLES)}"`,
          contentType: "text/vtt",
        };
      },
    } as unknown as GatewayApiClient;
    // The Host describes a file that is one byte beyond the bound the workbench reads.
    const huge = { ...descriptor, bytes: 64 * 1024 * 1024 + 1 };
    render(
      <DeliveryCard
        client={clientOf(sent, { descriptors: { [SUPPLEMENT_ZERO]: huge } })}
        api={api}
        jobId={JOB}
      />,
    );
    const button = await screen.findByRole("button", { name: "附件 1" });
    await act(async () => { fireEvent.click(button); });

    await waitFor(() => expect(screen.getByRole("alert").textContent).toBe(attachmentTooLargeText()));
    // The bytes were never asked for, and nothing was saved.
    expect(asked).toEqual([]);
    expect(download.created).toHaveLength(0);
    expect(download.names).toEqual([]);
  });
});
