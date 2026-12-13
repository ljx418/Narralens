/**
 * NL-013 D-06 · the browser's own reading of the feedback wire.
 *
 * The gap this closes (blocker B4 of the integrated review): the frozen wire makes the
 * two offsets of a shot or scene target OPTIONAL — a whole shot or a whole scene is
 * named by its id alone — but the browser insisted on both keys being there. A legal
 * first write therefore committed and then failed to parse, and every later read page
 * that carried that fact failed to parse as a whole. The same held for a target that
 * names only ONE of the two ends, which the wire allows and the Host accepts.
 *
 * These cases are about the decoder only: no Host, no browser and no database. What is
 * checked is the closedness that stays (an extra key is still a refusal), what becomes
 * legal (both offsets absent, and either offset alone), and what stays illegal (a
 * negative or fractional offset, an inverted range).
 *
 * The offsets are optional one by one, and the Host — not the browser — is what
 * resolves a missing end: it reads a missing start as 0 and a missing end as the bound
 * shot's duration. So the browser's job is to keep whatever was written, and to keep
 * whatever was left out out. It never completes a range of its own.
 */
import { expect, it } from "vitest";
import {
  readAnchorResolution,
  readFeedbackAnchorTarget,
  readFeedbackCreateOutput,
  readFeedbackRead,
  readFeedbackResolveOutput,
} from "../../../src/app/feedback-contract.js";

const DIGEST = "9".repeat(64);
const FORMAT = "narralens.feedback-anchor-target@1";

/** One feedback fact with the given target, as the Host writes it. */
function factWith(target: unknown): Record<string, unknown> {
  return {
    feedback_id: "fb-1",
    project_id: "project-1",
    run_id: "run-1",
    snapshot_id: "snapshot-3",
    source_digest: DIGEST,
    revision: 3,
    target,
    observed_start_frame: 0,
    observed_end_frame_exclusive: 900,
    body: "这一镜需要改。",
    created_by: "creator-1",
    created_at: "2026-11-11T00:00:00.000Z",
  };
}

/** The projection the Host attaches to a read item. */
const PROJECTION = {
  snapshot_id: "snapshot-3",
  project_revision: 3,
  source_digest: DIGEST,
  anchor_resolution: {
    state: "resolved",
    feedback_id: "fb-1",
    chapter_key: "chapter-1",
    chapter_ordinal: 0,
    paragraph_ids: ["para-1"],
    shot_ids: ["shot-1"],
    scene_ids: ["scene-1"],
    clip_ids: ["clip-1"],
    start_frame: 0,
    end_frame_exclusive: 900,
    segments: [{ start_frame: 0, end_frame_exclusive: 900, shot_ids: ["shot-1"] }],
    envelope_relocated: false,
    same_source_digest: true,
  },
};

it("reads a whole shot — both offsets absent — as a valid target", () => {
  const read = readFeedbackAnchorTarget({ format: FORMAT, kind: "shot", shot_id: "shot-1" });
  expect(read).toEqual({ format: FORMAT, kind: "shot", shot_id: "shot-1" });
  /* The absent offsets stay absent: none is dropped and none is invented. */
  expect(Object.prototype.hasOwnProperty.call(read, "offset_start_frame")).toBe(false);
  expect(Object.prototype.hasOwnProperty.call(read, "offset_end_frame_exclusive")).toBe(false);
});

it("reads a whole scene — both offsets absent — as a valid target", () => {
  const read = readFeedbackAnchorTarget({ format: FORMAT, kind: "scene", scene_id: "scene-1" });
  expect(read).toEqual({ format: FORMAT, kind: "scene", scene_id: "scene-1" });
  expect(Object.prototype.hasOwnProperty.call(read, "offset_start_frame")).toBe(false);
  expect(Object.prototype.hasOwnProperty.call(read, "offset_end_frame_exclusive")).toBe(false);
});

it("keeps both offsets of a sub-range target", () => {
  const read = readFeedbackAnchorTarget({
    format: FORMAT,
    kind: "shot",
    shot_id: "shot-1",
    offset_start_frame: 300,
    offset_end_frame_exclusive: 330,
  });
  expect(read).toEqual({
    format: FORMAT,
    kind: "shot",
    shot_id: "shot-1",
    offset_start_frame: 300,
    offset_end_frame_exclusive: 330,
  });
});

it("keeps a shot target that names only the start, and does not complete it", () => {
  const read = readFeedbackAnchorTarget({
    format: FORMAT,
    kind: "shot",
    shot_id: "shot-1",
    offset_start_frame: 300,
  });
  expect(read).toEqual({
    format: FORMAT,
    kind: "shot",
    shot_id: "shot-1",
    offset_start_frame: 300,
  });
  /* The end the Host leaves out stays out: the browser does not answer the Host's
     question with a frame of its own. */
  expect(Object.prototype.hasOwnProperty.call(read, "offset_end_frame_exclusive")).toBe(false);
});

it("keeps a shot target that names only the end, and does not complete it", () => {
  const read = readFeedbackAnchorTarget({
    format: FORMAT,
    kind: "shot",
    shot_id: "shot-1",
    offset_end_frame_exclusive: 330,
  });
  expect(read).toEqual({
    format: FORMAT,
    kind: "shot",
    shot_id: "shot-1",
    offset_end_frame_exclusive: 330,
  });
  expect(Object.prototype.hasOwnProperty.call(read, "offset_start_frame")).toBe(false);
});

it("keeps a scene target that names only the start, and does not complete it", () => {
  const read = readFeedbackAnchorTarget({
    format: FORMAT,
    kind: "scene",
    scene_id: "scene-1",
    offset_start_frame: 300,
  });
  expect(read).toEqual({
    format: FORMAT,
    kind: "scene",
    scene_id: "scene-1",
    offset_start_frame: 300,
  });
  expect(Object.prototype.hasOwnProperty.call(read, "offset_end_frame_exclusive")).toBe(false);
});

it("keeps a scene target that names only the end, and does not complete it", () => {
  const read = readFeedbackAnchorTarget({
    format: FORMAT,
    kind: "scene",
    scene_id: "scene-1",
    offset_end_frame_exclusive: 330,
  });
  expect(read).toEqual({
    format: FORMAT,
    kind: "scene",
    scene_id: "scene-1",
    offset_end_frame_exclusive: 330,
  });
  expect(Object.prototype.hasOwnProperty.call(read, "offset_start_frame")).toBe(false);
});

it("refuses a single offset that is negative or fractional", () => {
  expect(() => readFeedbackAnchorTarget({
    format: FORMAT,
    kind: "shot",
    shot_id: "shot-1",
    offset_start_frame: -1,
  })).toThrow();
  expect(() => readFeedbackAnchorTarget({
    format: FORMAT,
    kind: "shot",
    shot_id: "shot-1",
    offset_end_frame_exclusive: 330.5,
  })).toThrow();
  expect(() => readFeedbackAnchorTarget({
    format: FORMAT,
    kind: "scene",
    scene_id: "scene-1",
    offset_start_frame: null,
  })).toThrow();
  expect(() => readFeedbackAnchorTarget({
    format: FORMAT,
    kind: "scene",
    scene_id: "scene-1",
    offset_end_frame_exclusive: null,
  })).toThrow();
});

it("refuses an inverted or empty half-open range", () => {
  expect(() => readFeedbackAnchorTarget({
    format: FORMAT,
    kind: "shot",
    shot_id: "shot-1",
    offset_start_frame: 330,
    offset_end_frame_exclusive: 300,
  })).toThrow();
  expect(() => readFeedbackAnchorTarget({
    format: FORMAT,
    kind: "shot",
    shot_id: "shot-1",
    offset_start_frame: 300,
    offset_end_frame_exclusive: 300,
  })).toThrow();
  expect(() => readFeedbackAnchorTarget({
    format: FORMAT,
    kind: "scene",
    scene_id: "scene-1",
    offset_start_frame: 330,
    offset_end_frame_exclusive: 300,
  })).toThrow();
});

it("refuses a negative or fractional offset", () => {
  expect(() => readFeedbackAnchorTarget({
    format: FORMAT,
    kind: "shot",
    shot_id: "shot-1",
    offset_start_frame: -1,
    offset_end_frame_exclusive: 330,
  })).toThrow();
  expect(() => readFeedbackAnchorTarget({
    format: FORMAT,
    kind: "shot",
    shot_id: "shot-1",
    offset_start_frame: 300,
    offset_end_frame_exclusive: 330.5,
  })).toThrow();
  expect(() => readFeedbackAnchorTarget({
    format: FORMAT,
    kind: "scene",
    scene_id: "scene-1",
    offset_start_frame: 300,
    offset_end_frame_exclusive: null,
  })).toThrow();
});

it("still refuses a target that carries a field outside the contract", () => {
  expect(() => readFeedbackAnchorTarget({
    format: FORMAT,
    kind: "shot",
    shot_id: "shot-1",
    offset_start_frame: 300,
    offset_end_frame_exclusive: 330,
    offset_middle: 315,
  })).toThrow();
  expect(() => readFeedbackAnchorTarget({
    format: FORMAT,
    kind: "shot",
    shot_id: "shot-1",
    clip_id: "clip-1",
  })).toThrow();
});

it("reads a whole-shot target back out of a create answer", () => {
  const created = readFeedbackCreateOutput({
    item: {
      feedback: factWith({ format: FORMAT, kind: "shot", shot_id: "shot-1" }),
      resolution: null,
    },
  });
  expect(created.item.feedback.target).toEqual({ format: FORMAT, kind: "shot", shot_id: "shot-1" });
});

it("reads a whole-scene target back out of a read answer", () => {
  const read = readFeedbackRead({
    items: [{
      item: {
        feedback: factWith({ format: FORMAT, kind: "scene", scene_id: "scene-1" }),
        resolution: null,
      },
      current_projection: PROJECTION,
    }],
    next_after_feedback_id: null,
  });
  expect(read.items[0]!.item.feedback.target).toEqual({ format: FORMAT, kind: "scene", scene_id: "scene-1" });
});

it("reads a whole-shot target back out of a resolve answer", () => {
  const resolved = readFeedbackResolveOutput({
    item: {
      feedback: factWith({ format: FORMAT, kind: "shot", shot_id: "shot-1" }),
      resolution: {
        resolution_id: "res-1",
        project_id: "project-1",
        feedback_id: "fb-1",
        resolved_by: "creator-1",
        resolved_at: "2026-11-11T02:00:00.000Z",
        note: null,
      },
    },
  });
  expect(resolved.item.feedback.target).toEqual({ format: FORMAT, kind: "shot", shot_id: "shot-1" });
  expect(resolved.item.resolution).not.toBeNull();
});

it("reads a start-only target back out of a create answer, unchanged", () => {
  const target = { format: FORMAT, kind: "shot", shot_id: "shot-1", offset_start_frame: 300 };
  const created = readFeedbackCreateOutput({
    item: {
      feedback: factWith(target),
      resolution: null,
    },
  });
  expect(created.item.feedback.target).toEqual(target);
  /* The round trip does not close the range either. */
  expect(Object.prototype.hasOwnProperty.call(created.item.feedback.target, "offset_end_frame_exclusive")).toBe(false);
});

it("reads an end-only target back out of a read answer, unchanged", () => {
  const target = { format: FORMAT, kind: "shot", shot_id: "shot-1", offset_end_frame_exclusive: 330 };
  const read = readFeedbackRead({
    items: [{
      item: {
        feedback: factWith(target),
        resolution: null,
      },
      current_projection: PROJECTION,
    }],
    next_after_feedback_id: null,
  });
  expect(read.items[0]!.item.feedback.target).toEqual(target);
  expect(Object.prototype.hasOwnProperty.call(read.items[0]!.item.feedback.target, "offset_start_frame")).toBe(false);
});

it("reads a start-only scene target back out of a resolve answer, unchanged", () => {
  const target = { format: FORMAT, kind: "scene", scene_id: "scene-1", offset_start_frame: 300 };
  const resolved = readFeedbackResolveOutput({
    item: {
      feedback: factWith(target),
      resolution: {
        resolution_id: "res-1",
        project_id: "project-1",
        feedback_id: "fb-1",
        resolved_by: "creator-1",
        resolved_at: "2026-11-11T02:00:00.000Z",
        note: null,
      },
    },
  });
  expect(resolved.item.feedback.target).toEqual(target);
  expect(Object.prototype.hasOwnProperty.call(resolved.item.feedback.target, "offset_end_frame_exclusive")).toBe(false);
  expect(resolved.item.resolution).not.toBeNull();
});

it("refuses a whole-shot fact whose target names a field outside the contract", () => {
  expect(() => readFeedbackCreateOutput({
    item: {
      feedback: factWith({
        format: FORMAT,
        kind: "shot",
        shot_id: "shot-1",
        observed_end_frame_exclusive: 900,
      }),
      resolution: null,
    },
  })).toThrow();
});

/**
 * The segments of a resolved anchor.
 *
 * A segment is the exact frames a run of shots covers — a half-open range. The Host
 * writes them as maximal contiguous runs of shots, so a segment never covers no frame
 * at all. An EMPTY range (end === start) and an INVERTED one (end < start) are refused
 * here rather than shown as a range that names no frame.
 */
function anchorWith(segments: unknown[]): Record<string, unknown> {
  return {
    ...PROJECTION.anchor_resolution,
    segments,
  };
}

it("keeps a segment whose range covers frames", () => {
  const read = readAnchorResolution(anchorWith([
    { start_frame: 100, end_frame_exclusive: 300, shot_ids: ["shot-2"] },
  ]));
  expect(read.state).toBe("resolved");
  if (read.state !== "resolved") throw new Error("UNREACHABLE");
  expect(read.segments).toEqual([{ start_frame: 100, end_frame_exclusive: 300, shot_ids: ["shot-2"] }]);
});

it("refuses an empty segment range", () => {
  expect(() => readAnchorResolution(anchorWith([
    { start_frame: 300, end_frame_exclusive: 300, shot_ids: ["shot-2"] },
  ]))).toThrow();
  expect(() => readAnchorResolution(anchorWith([
    { start_frame: 0, end_frame_exclusive: 0, shot_ids: [] },
  ]))).toThrow();
});

it("refuses an inverted segment range", () => {
  expect(() => readAnchorResolution(anchorWith([
    { start_frame: 300, end_frame_exclusive: 100, shot_ids: ["shot-2"] },
  ]))).toThrow();
});

it("refuses a read page that carries an inverted segment", () => {
  expect(() => readFeedbackRead({
    items: [{
      item: {
        feedback: factWith({ format: FORMAT, kind: "shot", shot_id: "shot-1" }),
        resolution: null,
      },
      current_projection: {
        ...PROJECTION,
        anchor_resolution: anchorWith([
          { start_frame: 900, end_frame_exclusive: 100, shot_ids: ["shot-1"] },
        ]),
      },
    }],
    next_after_feedback_id: null,
  })).toThrow();
});

/**
 * The two mutations answer with two different states, even though they share one wire
 * shape: a create answers with a fact that has no resolution yet, and a resolve
 * answers with the fact and the resolution it just appended.
 */
it("refuses a create answer that already carries a resolution", () => {
  expect(() => readFeedbackCreateOutput({
    item: {
      feedback: factWith({ format: FORMAT, kind: "shot", shot_id: "shot-1" }),
      resolution: {
        resolution_id: "res-1",
        project_id: "project-1",
        feedback_id: "fb-1",
        resolved_by: "creator-1",
        resolved_at: "2026-11-11T02:00:00.000Z",
        note: null,
      },
    },
  })).toThrow();
});

it("refuses a resolve answer that carries no resolution", () => {
  expect(() => readFeedbackResolveOutput({
    item: {
      feedback: factWith({ format: FORMAT, kind: "shot", shot_id: "shot-1" }),
      resolution: null,
    },
  })).toThrow();
});
