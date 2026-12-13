import { describe, expect, it } from "vitest";
import { runQualityControl, type SupplementCheck } from "../../../src/host/delivery/qc.js";
import type { QCItem } from "../../../src/contracts/agent-driven-types.js";
import { renderSpec, runnerOf } from "./support.js";

/**
 * THE COVER IN THE QUALITY CONTROL (NL-010 stage closure).
 *
 * The cover is OPTIONAL. A delivery without one is an ordinary delivery: it must not
 * be blocked, and it must not be reported as a cover that passed either. So the
 * absence of a cover is a `not_applicable` WITH a reason — "not applicable" without a
 * reason is how a skipped check becomes an invisible one — and the presence of one is
 * a fact about the bytes that really travel with the package.
 *
 * The cover is recognised by the ROLE the snapshot gave it. A file that is called a
 * cover but does not travel with the package is not a cover.
 *
 * What this file proves:
 *
 * - a delivery with no cover gets exactly one `cover` item, `not_applicable`, and it
 *   says why; the delivery is not blocked, because `not_applicable` is a state the
 *   delivery gate accepts;
 * - a delivery whose cover travels with the package gets a `cover` item that passes
 *   and names the supplement it is;
 * - a cover whose bytes are not the ones that were cleared blocks the delivery, and
 *   the `cover` item says so instead of passing;
 * - the ten machine checks are unchanged: the cover adds one item and moves none.
 */

const MEDIA = "/tmp/does-not-need-to-exist.mp4";
const DELIVERY = "d_0123456789abcdef0123456789abcdef";

const RIGHTS: SupplementCheck = {
  id: "sup0",
  role: "rights",
  sha256: "b".repeat(64),
  bytes: 11,
  actual_sha256: "b".repeat(64),
  actual_bytes: 11,
};

const COVER: SupplementCheck = {
  id: "sup1",
  role: "cover",
  sha256: "c".repeat(64),
  bytes: 7,
  actual_sha256: "c".repeat(64),
  actual_bytes: 7,
};

const MACHINE_ITEMS = [
  "media_container",
  "media_video_codec",
  "media_audio_codec",
  "media_dimensions",
  "media_frame_rate",
  "media_streams",
  "media_frames",
  "media_duration",
  "media_full_decode",
  "supplements",
];

function item(items: readonly QCItem[], id: string): QCItem | undefined {
  return items.find((entry) => entry.id === id);
}

async function control(supplements: readonly SupplementCheck[]) {
  return await runQualityControl({
    media_path: MEDIA,
    delivery_id: DELIVERY,
    render_spec: renderSpec(),
    supplements,
    required_supplements: ["rights"],
    expected_frames: 60,
    expected_duration_seconds: 2,
    runner: runnerOf({}),
    timeout_ms: 1000,
    signal: undefined,
  });
}

describe("the cover in the quality control", () => {
  it("reports a delivery without a cover as not applicable, with a reason, and does not block it", async () => {
    const result = await control([RIGHTS]);

    const cover = item(result.items, "cover");
    expect(cover).toBeDefined();
    expect(cover?.status).toBe("not_applicable");
    // The reason is not decoration: it says that the cover is optional and that its
    // absence is not a defect.
    expect(cover?.reason.length).toBeGreaterThan(0);
    expect(cover?.reason).toContain("no cover");
    expect(cover?.reason).toContain("optional");
    // A delivery without a cover is an ordinary delivery: it is not blocked, and
    // every item it carries is in a state the delivery gate accepts.
    expect(result.blocked).toBe(false);
    expect(result.items.every((entry) => ["pass", "not_applicable"].includes(entry.status))).toBe(true);
    // Exactly one cover item: a second one would be a second opinion about the same
    // fact.
    expect(result.items.filter((entry) => entry.id === "cover")).toHaveLength(1);
  });

  it("reports a cover that travels with the package, and names it", async () => {
    const result = await control([RIGHTS, COVER]);

    const cover = item(result.items, "cover");
    expect(cover?.status).toBe("pass");
    expect(cover?.reason).toContain(COVER.id);
    expect(cover?.reason).toContain(COVER.sha256);
    expect(result.blocked).toBe(false);
  });

  it("blocks a cover whose bytes are not the ones that were cleared", async () => {
    const drifted: SupplementCheck = { ...COVER, actual_sha256: "d".repeat(64), actual_bytes: 8 };
    const result = await control([RIGHTS, drifted]);

    expect(item(result.items, "cover")?.status).toBe("block");
    expect(item(result.items, "cover")?.reason).toContain(COVER.id);
    expect(item(result.items, "supplements")?.status).toBe("block");
    expect(result.blocked).toBe(true);
  });

  it("leaves the ten machine checks exactly as they were", async () => {
    const withoutCover = await control([RIGHTS]);
    const withCover = await control([RIGHTS, COVER]);

    for (const id of MACHINE_ITEMS) {
      expect(item(withoutCover.items, id)?.status).toBe("pass");
      expect(item(withCover.items, id)?.status).toBe("pass");
    }
    // The cover is ONE more item, not a different set of them.
    expect(withoutCover.items.map((entry) => entry.id)).toEqual([...MACHINE_ITEMS, "cover"]);
    expect(withCover.items.map((entry) => entry.id)).toEqual([...MACHINE_ITEMS, "cover"]);
  });
});
