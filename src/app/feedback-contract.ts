import type {
  AnchorResolutionWire,
  AnchorSegmentWire,
  ChapterIndex,
  ChapterIndexRead,
  FeedbackAnchorTarget,
  FeedbackCreateOutput,
  FeedbackFact,
  FeedbackItem,
  FeedbackRead,
  FeedbackReadItem,
  FeedbackResolution,
  FeedbackResolveOutput,
} from "../contracts/agent-driven-types.js";

/**
 * NL-013 D-06 · the wire shapes of the chapter feedback loop, checked in the browser.
 *
 * The browser is the last boundary before a creator acts on an answer, so an answer
 * that is not the reviewed shape is refused here rather than shown. These checks are
 * deliberately closed: a field that is missing, of the wrong type, outside its bound or
 * simply *extra* refuses the whole answer, and no field is silently dropped or repaired.
 *
 * The closedness is the point. A reader that rebuilds an object from the keys it knows
 * accepts an answer with a foreign key in it and shows a version of the answer that
 * the Host never sent — so a caller could not tell a real answer from a repaired one.
 * Here an extra key is a refusal, never a repair.
 *
 * On top of the shape, the *identities* are checked against each other: the resolution
 * of a feedback belongs to that feedback and to the same project, the anchor projection
 * belongs to the feedback it is projected for, and the chapter index belongs to the
 * snapshot and revision it claims. A current snapshot and a current revision are never
 * empty: an answer that names no version names nothing.
 *
 * The checks do not replace the Host's own validation — the Host has already refused
 * everything it does not accept. They exist so a browser that receives something else
 * does not present it as a fact.
 */

const ID_PATTERN = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/;
const HEX64_PATTERN = /^[a-f0-9]{64}$/;
const TARGET_FORMAT = "narralens.feedback-anchor-target@1";
const INDEX_FORMAT = "narralens.chapter-index@1";

/** The bounds of the frozen wire schema, mirrored here so the browser agrees with it. */
const MAX_NAME = 256;
const MAX_SNAPSHOT = 128;
const MAX_TIMESTAMP = 64;
const MAX_BODY = 8000;
const MAX_NOTE = 4000;

/** The closed set of index refusal reasons. */
export const CHAPTER_INDEX_REFUSAL_REASONS = [
  "source_missing",
  "duplicate_id",
  "ambiguous_membership",
  "frame_conflict",
  "version_incompatible",
  "invalid_facts",
] as const;

/** The closed set of anchor stale reasons. */
export const ANCHOR_STALE_REASONS = [
  "version_incompatible",
  "source_missing",
  "duplicate_id",
  "ambiguous_membership",
  "frame_conflict",
  "invalid_facts",
  "project_mismatch",
  "not_found",
  "invalid_target",
  "target_out_of_range",
  "chapter_partition_missing",
] as const;

function fail(code: string): never {
  throw new Error(code);
}

function record(value: unknown, code: string): Record<string, unknown> {
  if (value === null || typeof value !== "object" || Array.isArray(value)) fail(code);
  return value as Record<string, unknown>;
}

/**
 * Every key that has to be there.
 *
 * A missing key is a refusal, not a default: an answer that leaves out the revision is
 * not an answer with an unknown revision.
 */
function present(source: Record<string, unknown>, keys: readonly string[], code: string): void {
  for (const key of keys) {
    if (!Object.prototype.hasOwnProperty.call(source, key)) fail(code);
  }
}

/**
 * Every key that may be there — and nothing else.
 *
 * This is the closedness the contract asks for: `additionalProperties:false` on the
 * wire, checked here as well. An extra key refuses the answer instead of being dropped.
 */
function closed(source: Record<string, unknown>, keys: readonly string[], code: string): void {
  for (const key of Object.keys(source)) {
    if (!keys.includes(key)) fail(code);
  }
}

/** A closed object: exactly these keys, all of them there. */
function closedObject(value: unknown, keys: readonly string[], code: string): Record<string, unknown> {
  const source = record(value, code);
  present(source, keys, code);
  closed(source, keys, code);
  return source;
}

function text(value: unknown, code: string): string {
  if (typeof value !== "string" || value.length === 0) fail(code);
  return value;
}

function boundedText(value: unknown, code: string, max: number): string {
  const found = text(value, code);
  if (found.length > max) fail(code);
  return found;
}

function optionalText(value: unknown, code: string, max: number): string | null {
  if (value === null) return null;
  if (typeof value !== "string") fail(code);
  if (value.length > max) fail(code);
  return value;
}

function identifier(value: unknown, code: string): string {
  const found = text(value, code);
  if (!ID_PATTERN.test(found)) fail(code);
  return found;
}

function boolean(value: unknown, code: string): boolean {
  if (typeof value !== "boolean") fail(code);
  return value;
}

function frame(value: unknown, code: string): number {
  if (!Number.isSafeInteger(value) || (value as number) < 0) fail(code);
  return value as number;
}

function integer(value: unknown, code: string): number {
  if (!Number.isSafeInteger(value)) fail(code);
  return value as number;
}

/** A revision is a version: never negative, never fractional. */
function revision(value: unknown, code: string): number {
  const found = integer(value, code);
  if (found < 0) fail(code);
  return found;
}

function textList(value: unknown, code: string): string[] {
  if (!Array.isArray(value)) fail(code);
  return value.map((entry) => boundedText(entry, code, MAX_NAME));
}

/** The anchor target of a feedback. Exactly one identity, plus an optional sub-range. */
export function readFeedbackAnchorTarget(value: unknown, code = "INVALID_FEEDBACK_TARGET"): FeedbackAnchorTarget {
  const source = record(value, code);
  const kind = source["kind"];
  if (kind === "chapter") {
    const closedTarget = closedObject(source, ["format", "kind", "chapter_key"], code);
    if (closedTarget["format"] !== TARGET_FORMAT) fail(code);
    return { format: TARGET_FORMAT, kind: "chapter", chapter_key: boundedText(closedTarget["chapter_key"], code, MAX_NAME) };
  }
  if (kind === "paragraph") {
    const closedTarget = closedObject(source, ["format", "kind", "paragraph_id"], code);
    if (closedTarget["format"] !== TARGET_FORMAT) fail(code);
    return {
      format: TARGET_FORMAT,
      kind: "paragraph",
      paragraph_id: boundedText(closedTarget["paragraph_id"], code, MAX_NAME),
    };
  }
  if (kind === "shot" || kind === "scene") {
    const idKey = kind === "shot" ? "shot_id" : "scene_id";
    /* The frozen wire makes EACH offset optional on its own: a target may name the
       WHOLE shot or the WHOLE scene and carry no offset at all, and it may name only
       one end of the sub-range. The offsets stay closed — an extra key is still a
       refusal — but a missing one is not a missing field. */
    present(source, ["format", "kind", idKey], code);
    closed(source, ["format", "kind", idKey, "offset_start_frame", "offset_end_frame_exclusive"], code);
    if (source["format"] !== TARGET_FORMAT) fail(code);
    const id = boundedText(source[idKey], code, MAX_NAME);
    const hasStart = Object.prototype.hasOwnProperty.call(source, "offset_start_frame");
    const hasEnd = Object.prototype.hasOwnProperty.call(source, "offset_end_frame_exclusive");
    /* Each end that IS there is checked on its own: a frame count is a whole,
       non-negative number. A missing end is not checked, and not guessed either. */
    const start = source["offset_start_frame"];
    const end = source["offset_end_frame_exclusive"];
    if (hasStart && (!Number.isSafeInteger(start) || (start as number) < 0)) fail(code);
    if (hasEnd && (!Number.isSafeInteger(end) || (end as number) < 0)) fail(code);
    /* When both ends are named they must make a non-empty half-open range. */
    if (hasStart && hasEnd && (end as number) <= (start as number)) fail(code);
    /* An absent offset stays absent, and the one that is there is kept as it is. The
       Host is the authority that resolves a missing start to 0 and a missing end to the
       bound shot's duration; the browser never derives an endpoint here, because a
       derived endpoint would be the browser's answer, not the Host's. */
    const offsets = {
      ...(hasStart ? { offset_start_frame: start as number } : {}),
      ...(hasEnd ? { offset_end_frame_exclusive: end as number } : {}),
    };
    if (kind === "shot") {
      return { format: TARGET_FORMAT, kind: "shot", shot_id: id, ...offsets };
    }
    return { format: TARGET_FORMAT, kind: "scene", scene_id: id, ...offsets };
  }
  return fail(code);
}

/** One segment of the exact frames a target covers. */
function readSegment(value: unknown, code: string): AnchorSegmentWire {
  const source = closedObject(value, ["start_frame", "end_frame_exclusive", "shot_ids"], code);
  const start = frame(source["start_frame"], code);
  const end = frame(source["end_frame_exclusive"], code);
  /* A segment is the exact frames a run of shots covers: a half-open range. An EMPTY
     range (end === start) and an INVERTED one (end < start) cover no frames at all, so
     they are not the segment of anything — the Host writes segments as maximal
     contiguous runs of shots and never writes one of them. The browser refuses such an
     answer rather than showing a range that names no frame. */
  if (end <= start) fail(code);
  return {
    start_frame: start,
    end_frame_exclusive: end,
    shot_ids: textList(source["shot_ids"], code),
  };
}

/** The wire projection of one anchor. */
export function readAnchorResolution(value: unknown, code = "INVALID_ANCHOR_RESOLUTION"): AnchorResolutionWire {
  const source = record(value, code);
  const state = source["state"];
  if (state === "resolved") {
    const resolved = closedObject(
      source,
      [
        "state",
        "feedback_id",
        "chapter_key",
        "chapter_ordinal",
        "paragraph_ids",
        "shot_ids",
        "scene_ids",
        "clip_ids",
        "start_frame",
        "end_frame_exclusive",
        "segments",
        "envelope_relocated",
        "same_source_digest",
      ],
      code,
    );
    const chapterKey = resolved["chapter_key"];
    const chapterOrdinal = resolved["chapter_ordinal"];
    if (chapterKey !== null && typeof chapterKey !== "string") fail(code);
    if (chapterKey !== null && (chapterKey as string).length > MAX_NAME) fail(code);
    if (chapterOrdinal !== null && (!Number.isSafeInteger(chapterOrdinal) || (chapterOrdinal as number) < 0)) {
      fail(code);
    }
    const segments = resolved["segments"];
    if (!Array.isArray(segments)) fail(code);
    return {
      state: "resolved",
      feedback_id: identifier(resolved["feedback_id"], code),
      chapter_key: chapterKey as string | null,
      chapter_ordinal: chapterOrdinal as number | null,
      paragraph_ids: textList(resolved["paragraph_ids"], code),
      shot_ids: textList(resolved["shot_ids"], code),
      scene_ids: textList(resolved["scene_ids"], code),
      clip_ids: textList(resolved["clip_ids"], code),
      start_frame: frame(resolved["start_frame"], code),
      end_frame_exclusive: frame(resolved["end_frame_exclusive"], code),
      segments: segments.map((segment) => readSegment(segment, code)),
      envelope_relocated: boolean(resolved["envelope_relocated"], code),
      same_source_digest: boolean(resolved["same_source_digest"], code),
    };
  }
  if (state === "stale") {
    const stale = closedObject(source, ["state", "feedback_id", "reason"], code);
    const reason = text(stale["reason"], code);
    if (!(ANCHOR_STALE_REASONS as readonly string[]).includes(reason)) fail(code);
    return {
      state: "stale",
      feedback_id: identifier(stale["feedback_id"], code),
      reason: reason as Extract<AnchorResolutionWire, { state: "stale" }>["reason"],
    };
  }
  return fail(code);
}

/** One immutable feedback fact. */
export function readFeedbackFact(value: unknown, code = "INVALID_FEEDBACK_FACT"): FeedbackFact {
  const source = closedObject(
    value,
    [
      "feedback_id",
      "project_id",
      "run_id",
      "snapshot_id",
      "source_digest",
      "revision",
      "target",
      "observed_start_frame",
      "observed_end_frame_exclusive",
      "body",
      "created_by",
      "created_at",
    ],
    code,
  );
  const sourceDigest = text(source["source_digest"], code);
  if (!HEX64_PATTERN.test(sourceDigest)) fail(code);
  return {
    feedback_id: identifier(source["feedback_id"], code),
    project_id: identifier(source["project_id"], code),
    run_id: identifier(source["run_id"], code),
    snapshot_id: boundedText(source["snapshot_id"], code, MAX_SNAPSHOT),
    source_digest: sourceDigest,
    revision: revision(source["revision"], code),
    target: readFeedbackAnchorTarget(source["target"], code),
    observed_start_frame: frame(source["observed_start_frame"], code),
    observed_end_frame_exclusive: frame(source["observed_end_frame_exclusive"], code),
    body: boundedText(source["body"], code, MAX_BODY),
    created_by: identifier(source["created_by"], code),
    created_at: boundedText(source["created_at"], code, MAX_TIMESTAMP),
  };
}

/** One immutable resolution fact. */
export function readFeedbackResolution(value: unknown, code = "INVALID_FEEDBACK_RESOLUTION"): FeedbackResolution {
  const source = closedObject(
    value,
    ["resolution_id", "project_id", "feedback_id", "resolved_by", "resolved_at", "note"],
    code,
  );
  return {
    resolution_id: identifier(source["resolution_id"], code),
    project_id: identifier(source["project_id"], code),
    feedback_id: identifier(source["feedback_id"], code),
    resolved_by: identifier(source["resolved_by"], code),
    resolved_at: boundedText(source["resolved_at"], code, MAX_TIMESTAMP),
    note: optionalText(source["note"], code, MAX_NOTE),
  };
}

/** One fact and its resolution. */
export function readFeedbackItem(value: unknown, code = "INVALID_FEEDBACK_ITEM"): FeedbackItem {
  const source = closedObject(value, ["feedback", "resolution"], code);
  const feedback = readFeedbackFact(source["feedback"], code);
  const resolution = source["resolution"];
  if (resolution === null) {
    return { feedback, resolution: null };
  }
  const read = readFeedbackResolution(resolution, code);
  /* The resolution belongs to THIS feedback, in THIS project. A resolution of another
     feedback is not this feedback's state, and a resolution of another project is not
     this project's business. */
  if (read.feedback_id !== feedback.feedback_id) fail(code);
  if (read.project_id !== feedback.project_id) fail(code);
  return { feedback, resolution: read };
}

/** One fact with its current projection. */
export function readFeedbackReadItem(value: unknown, code = "INVALID_FEEDBACK_READ_ITEM"): FeedbackReadItem {
  const source = closedObject(value, ["item", "current_projection"], code);
  const item = readFeedbackItem(source["item"], code);
  const projection = closedObject(
    source["current_projection"],
    ["snapshot_id", "project_revision", "source_digest", "anchor_resolution"],
    code,
  );
  const sourceDigest = text(projection["source_digest"], code);
  if (!HEX64_PATTERN.test(sourceDigest)) fail(code);
  const anchor = readAnchorResolution(projection["anchor_resolution"], code);
  /* The projection is the projection OF this feedback. */
  if (anchor.feedback_id !== item.feedback.feedback_id) fail(code);
  return {
    item,
    current_projection: {
      snapshot_id: boundedText(projection["snapshot_id"], code, MAX_SNAPSHOT),
      project_revision: revision(projection["project_revision"], code),
      source_digest: sourceDigest,
      anchor_resolution: anchor,
    },
  };
}

/** The read answer: the facts of a project and the projection of every one of them. */
export function readFeedbackRead(value: unknown, code = "INVALID_FEEDBACK_READ"): FeedbackRead {
  const source = closedObject(value, ["items", "next_after_feedback_id"], code);
  const items = source["items"];
  if (!Array.isArray(items)) fail(code);
  const next = source["next_after_feedback_id"];
  if (next !== null && typeof next !== "string") fail(code);
  if (next !== null && !ID_PATTERN.test(next)) fail(code);
  const read = items.map((item) => readFeedbackReadItem(item, code));
  /* One read is one project's feedback. Two projects in one answer is not an answer. */
  const first = read[0];
  if (first !== undefined) {
    for (const item of read) {
      if (item.item.feedback.project_id !== first.item.feedback.project_id) fail(code);
    }
  }
  return { items: read, next_after_feedback_id: next };
}

/** The chapter index of the current committed snapshot. */
export function readChapterIndexRead(value: unknown, code = "INVALID_CHAPTER_INDEX_READ"): ChapterIndexRead {
  const source = record(value, code);
  const status = source["status"];
  if (status === "refused") {
    const refused = closedObject(source, ["status", "project_id", "run_id", "reason"], code);
    const reason = text(refused["reason"], code);
    if (!(CHAPTER_INDEX_REFUSAL_REASONS as readonly string[]).includes(reason)) fail(code);
    return {
      status: "refused",
      project_id: identifier(refused["project_id"], code),
      run_id: identifier(refused["run_id"], code),
      reason: reason as Extract<ChapterIndexRead, { status: "refused" }>["reason"],
    };
  }
  if (status !== "ready") fail(code);
  const ready = closedObject(
    source,
    ["status", "project_id", "run_id", "project_revision", "snapshot_id", "source_digest", "index"],
    code,
  );
  const sourceDigest = text(ready["source_digest"], code);
  if (!HEX64_PATTERN.test(sourceDigest)) fail(code);
  const projectId = identifier(ready["project_id"], code);
  const runId = identifier(ready["run_id"], code);
  const projectRevision = revision(ready["project_revision"], code);
  const snapshotId = boundedText(ready["snapshot_id"], code, MAX_SNAPSHOT);
  const index = readChapterIndex(ready["index"], code);
  /* The index belongs to the answer that carries it: the same project, the same
     snapshot, the same digest and the same revision. An index of another revision is
     not the current revision's directory. */
  if (index.project_id !== projectId) fail(code);
  if (index.snapshot_id !== snapshotId) fail(code);
  if (index.source_digest !== sourceDigest) fail(code);
  if (index.revision !== projectRevision) fail(code);
  return {
    status: "ready",
    project_id: projectId,
    run_id: runId,
    project_revision: projectRevision,
    snapshot_id: snapshotId,
    source_digest: sourceDigest,
    index,
  };
}

/** The chapter index itself. */
function readChapterIndex(value: unknown, code: string): ChapterIndex {
  const source = closedObject(
    value,
    [
      "format",
      "project_id",
      "snapshot_id",
      "source_digest",
      "revision",
      "fps",
      "frame_count",
      "chapters",
      "paragraphs",
      "shots",
      "unassigned_paragraph_ids",
      "consumer_graph",
    ],
    code,
  );
  if (source["format"] !== INDEX_FORMAT) fail(code);
  const sourceDigest = text(source["source_digest"], code);
  if (!HEX64_PATTERN.test(sourceDigest)) fail(code);
  const fps = source["fps"];
  if (typeof fps !== "number" || !Number.isFinite(fps) || fps <= 0) fail(code);
  const chapters = source["chapters"];
  const paragraphs = source["paragraphs"];
  const shots = source["shots"];
  if (!Array.isArray(chapters) || !Array.isArray(paragraphs) || !Array.isArray(shots)) fail(code);
  const consumerGraph = source["consumer_graph"];
  if (consumerGraph !== "present" && consumerGraph !== "absent") fail(code);
  return {
    format: INDEX_FORMAT,
    project_id: identifier(source["project_id"], code),
    snapshot_id: boundedText(source["snapshot_id"], code, MAX_SNAPSHOT),
    source_digest: sourceDigest,
    revision: revision(source["revision"], code),
    fps,
    frame_count: integer(source["frame_count"], code),
    chapters: chapters.map((chapter) => {
      const entry = closedObject(
        chapter,
        [
          "chapter_key",
          "ordinal",
          "paragraph_ids",
          "shot_ids",
          "scene_ids",
          "start_frame",
          "end_frame_exclusive",
          "contiguous",
        ],
        code,
      );
      return {
        chapter_key: boundedText(entry["chapter_key"], code, MAX_NAME),
        ordinal: revision(entry["ordinal"], code),
        paragraph_ids: textList(entry["paragraph_ids"], code),
        shot_ids: textList(entry["shot_ids"], code),
        scene_ids: textList(entry["scene_ids"], code),
        start_frame: frame(entry["start_frame"], code),
        end_frame_exclusive: frame(entry["end_frame_exclusive"], code),
        contiguous: boolean(entry["contiguous"], code),
      };
    }),
    paragraphs: paragraphs.map((paragraph) => {
      const entry = closedObject(
        paragraph,
        ["paragraph_id", "chapter_key", "shot_ids", "start_frame", "end_frame_exclusive"],
        code,
      );
      const chapterKey = entry["chapter_key"];
      if (chapterKey !== null && typeof chapterKey !== "string") fail(code);
      if (chapterKey !== null && (chapterKey as string).length > MAX_NAME) fail(code);
      return {
        paragraph_id: boundedText(entry["paragraph_id"], code, MAX_NAME),
        chapter_key: chapterKey as string | null,
        shot_ids: textList(entry["shot_ids"], code),
        start_frame: frame(entry["start_frame"], code),
        end_frame_exclusive: frame(entry["end_frame_exclusive"], code),
      };
    }),
    shots: shots.map((shot) => {
      const entry = closedObject(
        shot,
        ["shot_id", "paragraph_id", "clip_ids", "start_frame", "end_frame_exclusive", "scene_id"],
        code,
      );
      const sceneId = entry["scene_id"];
      if (sceneId !== null && typeof sceneId !== "string") fail(code);
      if (sceneId !== null && (sceneId as string).length > MAX_NAME) fail(code);
      return {
        shot_id: boundedText(entry["shot_id"], code, MAX_NAME),
        paragraph_id: boundedText(entry["paragraph_id"], code, MAX_NAME),
        clip_ids: textList(entry["clip_ids"], code),
        start_frame: frame(entry["start_frame"], code),
        end_frame_exclusive: frame(entry["end_frame_exclusive"], code),
        scene_id: sceneId as string | null,
      };
    }),
    unassigned_paragraph_ids: textList(source["unassigned_paragraph_ids"], code),
    consumer_graph: consumerGraph,
  };
}

/** The answer of a create. */
export function readFeedbackCreateOutput(value: unknown, code = "INVALID_FEEDBACK_CREATE"): FeedbackCreateOutput {
  const source = closedObject(value, ["item"], code);
  const item = readFeedbackItem(source["item"], code);
  /* A create answers with the fact that was just written, and that fact has NO
     resolution yet: the opinion is written, and it stays written. A reply that already
     carries a resolution is not the answer of a create — it is the answer of some other
     operation, or of a later one — and it is refused rather than shown as the result of
     this write. */
  if (item.resolution !== null) fail(code);
  return { item };
}

/** The answer of a resolve. */
export function readFeedbackResolveOutput(value: unknown, code = "INVALID_FEEDBACK_RESOLVE"): FeedbackResolveOutput {
  const source = closedObject(value, ["item"], code);
  const item = readFeedbackItem(source["item"], code);
  /* A resolve answers with the fact AND the resolution it just appended. A reply
     without one has not resolved anything, so it is not the answer of a resolve. */
  if (item.resolution === null) fail(code);
  return { item };
}
