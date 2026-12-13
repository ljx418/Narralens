/**
 * Chapter location and feedback-anchor resolution — the Host read side of NL-013 D-05/D-06.
 *
 * WHAT THE REAL PRODUCERS ACTUALLY EMIT (measured, not assumed)
 * -------------------------------------------------------------
 * - The only stable content identity in a film is the **paragraph id**. In the personal and
 *   research profiles the script's `paragraph_id` is the outline's `section_id`, one for
 *   one (`src/host/creative/personal-outline-plan.ts`: `request.script.paragraphs.push({
 *   paragraph_id: section.section_id, ...})`), and `personalOutlineDigest` already
 *   refuses a duplicate section id.
 * - **No producer emits a chapter id.** `ReviewPackage.chapter_id` and `RunGate.chapter_id`
 *   are null in every production path: the only production publisher writes
 *   `chapter_id:null` (`src/host/agent-driven/created-preview-worker.ts`), and the
 *   research profile forwards whatever the caller passes
 *   (`src/host/creative/fixed-workflow-service.ts`). A chapter number is therefore not a
 *   fact that exists today; a chapter *boundary* is.
 * - The one **declared** chapter boundary that a producer really publishes is the research
 *   profile's `ResearchInputs.first_chapter_paragraph_ids` — an ordered set of paragraph
 *   ids, checked against the script and the storyboard by
 *   `src/host/creative/research-inputs.ts`. It declares exactly one chapter; the personal
 *   profile declares none.
 * - The frame intervals of the shots are a **derived** fact of the storyboard order
 *   (`src/host/render/native-draft-plan.ts` walks the shots and accumulates
 *   `duration_frames`), and the same walk is repeated by the published native consumer
 *   graph (`preparedSourceConsumerGraph`), which the committed snapshot authority
 *   re-derives from the retained `draft-plan.json` bytes
 *   (`src/host/agent-driven/committed-snapshot-authority.ts`).
 *
 * So a chapter here is a **DECLARED, ORDERED SET OF PARAGRAPH IDS**, never a position in
 * an array, never a heading, never a summary text. Its key is either the producer's own
 * chapter id (when a producer has one) or a content address over that paragraph id set.
 * The position of a chapter in the declared order is recorded as an `ordinal` and is
 * explicitly **not** part of its identity: reordering the chapters changes the ordinals
 * and leaves every key untouched, so an anchor made before the reorder still resolves.
 *
 * WHAT THIS MODULE REFUSES TO DO
 * ------------------------------
 * - It never guesses. A target whose id is missing, duplicated, ambiguous or out of
 *   range resolves to `stale` with a reason; it is never pointed at "the closest" thing.
 * - It never re-points across projects: an anchor of another project is stale.
 * - It never invents a chapter. Without a declared partition the index has no chapters
 *   and every chapter target is stale with `chapter_partition_missing`.
 * - It never widens a target. A paragraph's shots and a chapter's shots need not be
 *   contiguous in the storyboard order — another paragraph's shots can sit between two
 *   of them. The resolution therefore carries the **exact segments** of the target's own
 *   shots (each with its own half-open range and its own shot ids); the envelope
 *   (`start_frame` … `end_frame_exclusive`) is kept only as the display range, because
 *   the envelope alone would cover the other paragraph's shots.
 * - It never reads a target of another version. The target's `format` is checked
 *   exactly, and a target that carries another one is stale, not read as if it were this.
 * - Frame ranges are half-open `[start_frame, end_frame_exclusive)`, always.
 *
 * SCOPE OF THIS SLICE
 * -------------------
 * This is a pure read-side projection: it turns the facts of one committed revision into
 * a chapter index and resolves an anchor against it. It writes nothing, opens no
 * database, starts no Host and touches no public contract. The feedback *store*, the
 * workbench's create/resolve flow, the snapshot-reopen flow and the human trial stay
 * with the owners named in the NL-013 receipt.
 */

import { chapterKeyForParagraphs } from '../creative/chapter-identity.js';

/** The format of the projection this module produces. */
export const CHAPTER_INDEX_FORMAT = 'narralens.chapter-index@1' as const;

/** The format of the anchor target — the stable identity half of an anchor fact. */
export const ANCHOR_TARGET_FORMAT = 'narralens.feedback-anchor-target@1' as const;

/* -------------------------------------------------------------------------------------- */
/* The facts this module reads                                                             */
/* -------------------------------------------------------------------------------------- */

/**
 * The script of one revision. Structurally satisfied by the public `Script` contract, so
 * the artifact store's own row can be handed over unchanged.
 */
export interface ChapterScriptFact {
  readonly paragraphs: readonly { readonly paragraph_id: string }[];
}

/**
 * The storyboard of one revision. Structurally satisfied by the public `Storyboard`
 * contract: a `Storyboard` carries more fields than this, and every field it carries is
 * ignored here except the three bindings below.
 */
export interface ChapterStoryboardFact {
  readonly shots: readonly {
    readonly shot_id: string;
    readonly paragraph_id: string;
    readonly duration_frames: number;
  }[];
  readonly explainer_scenes?: readonly {
    readonly scene_id: string;
    readonly shot_id: string;
    readonly paragraph_id: string;
  }[];
}

/**
 * One published native consumer — the clip facts of the committed snapshot. Structurally
 * satisfied by the `clips` of `preparedSourceConsumerGraph`.
 */
export interface ChapterConsumerFact {
  readonly clip_id: string;
  readonly kind: string;
  readonly shot_id: string | null;
  readonly paragraph_id: string | null;
  readonly start_frame: number;
  readonly end_frame_exclusive: number;
}

/**
 * A declared chapter: an ordered set of paragraph ids, plus the producer's own chapter
 * id when the producer has one.
 */
export interface ChapterDeclaration {
  /** The producer's own chapter id, when a producer publishes one. */
  readonly chapter_id?: string;
  readonly paragraph_ids: readonly string[];
}

/**
 * The format of the facts this module reads. A producer that carries a different
 * version is refused, never read as if it were this one.
 */
export const CHAPTER_FACTS_FORMAT = 'narralens.chapter-facts@1' as const;

/** Everything the index is built from: one committed revision, read only. */
export interface ChapterFactsInput {
  /** Optional; when present it must be `CHAPTER_FACTS_FORMAT`. */
  readonly format?: string;
  readonly project_id: string;
  readonly snapshot_id: string;
  readonly source_digest: string;
  readonly revision: number;
  readonly fps: number;
  readonly script: ChapterScriptFact;
  readonly storyboard: ChapterStoryboardFact;
  /** The published native consumer graph. Optional; without it no clip id is known. */
  readonly consumers?: readonly ChapterConsumerFact[];
  /** The declared chapter partition. Absent ⇒ this revision declares no chapter. */
  readonly chapters?: readonly ChapterDeclaration[];
}

/* -------------------------------------------------------------------------------------- */
/* The projection                                                                          */
/* -------------------------------------------------------------------------------------- */

export interface ChapterShotEntry {
  readonly shot_id: string;
  readonly paragraph_id: string;
  /** The clip ids of this shot, when the consumer graph was supplied. */
  readonly clip_ids: readonly string[];
  readonly start_frame: number;
  readonly end_frame_exclusive: number;
  /** The scene bound to this shot, when the storyboard binds one. */
  readonly scene_id: string | null;
}

export interface ChapterParagraphEntry {
  readonly paragraph_id: string;
  /** The chapter this paragraph belongs to, or null when no declaration covers it. */
  readonly chapter_key: string | null;
  readonly shot_ids: readonly string[];
  readonly start_frame: number;
  readonly end_frame_exclusive: number;
}

export interface ChapterEntry {
  /** The chapter's identity. Never its position. */
  readonly chapter_key: string;
  /** The position in the declared order. Recorded, never used to identify. */
  readonly ordinal: number;
  readonly paragraph_ids: readonly string[];
  readonly shot_ids: readonly string[];
  readonly scene_ids: readonly string[];
  readonly start_frame: number;
  readonly end_frame_exclusive: number;
  /** False when another chapter's frames sit between this chapter's own frames. */
  readonly contiguous: boolean;
}

export interface ChapterIndex {
  readonly format: typeof CHAPTER_INDEX_FORMAT;
  readonly project_id: string;
  readonly snapshot_id: string;
  readonly source_digest: string;
  readonly revision: number;
  readonly fps: number;
  readonly frame_count: number;
  readonly chapters: readonly ChapterEntry[];
  readonly paragraphs: readonly ChapterParagraphEntry[];
  readonly shots: readonly ChapterShotEntry[];
  /** The paragraphs no declaration covers — a fact, not a chapter. */
  readonly unassigned_paragraph_ids: readonly string[];
  /** Whether the published consumer graph was part of these facts. */
  readonly consumer_graph: 'present' | 'absent';
}

/** Why a revision's facts could not be projected. */
export type ChapterIndexRefusalReason =
  | 'version_incompatible'
  | 'source_missing'
  | 'duplicate_id'
  | 'ambiguous_membership'
  | 'frame_conflict'
  | 'invalid_facts';

export type ChapterIndexResult =
  | { readonly state: 'ok'; readonly index: ChapterIndex }
  | {
      readonly state: 'refused';
      readonly reason: ChapterIndexRefusalReason;
      readonly detail: string;
    };

/* -------------------------------------------------------------------------------------- */
/* The anchor                                                                              */
/* -------------------------------------------------------------------------------------- */

/**
 * The stable identity an anchor names. Exactly one id, plus an optional half-open
 * sub-range *inside* the shot, counted from the shot's own first frame — so the
 * sub-range travels with the shot when the shot moves.
 */
export type FeedbackAnchorTarget =
  | {
      readonly format: typeof ANCHOR_TARGET_FORMAT;
      readonly kind: 'chapter';
      readonly chapter_key: string;
    }
  | {
      readonly format: typeof ANCHOR_TARGET_FORMAT;
      readonly kind: 'paragraph';
      readonly paragraph_id: string;
    }
  | {
      readonly format: typeof ANCHOR_TARGET_FORMAT;
      readonly kind: 'shot';
      readonly shot_id: string;
      readonly offset_start_frame?: number;
      readonly offset_end_frame_exclusive?: number;
    }
  | {
      readonly format: typeof ANCHOR_TARGET_FORMAT;
      readonly kind: 'scene';
      readonly scene_id: string;
      readonly offset_start_frame?: number;
      readonly offset_end_frame_exclusive?: number;
    };

/**
 * An anchor fact: "a person left this note here". The storage of these facts belongs to
 * the contract owner; this shape is what the resolver consumes, and the receipt records
 * it as the minimum contract for that store.
 */
export interface FeedbackAnchorFact {
  readonly anchor_id: string;
  readonly project_id: string;
  readonly snapshot_id: string;
  readonly source_digest: string;
  readonly revision: number;
  readonly target: FeedbackAnchorTarget;
  /** The range the anchor was made on, so a move can be told from a still. */
  readonly observed_start_frame: number;
  readonly observed_end_frame_exclusive: number;
  readonly body: string;
  readonly state: 'open' | 'resolved';
  readonly created_at: string;
}

/** Why an anchor no longer names what it named. */
export type AnchorStaleReason =
  | ChapterIndexRefusalReason
  | 'project_mismatch'
  | 'not_found'
  | 'invalid_target'
  | 'target_out_of_range'
  | 'chapter_partition_missing';

/**
 * One exact, normalized run of frames a target really covers.
 *
 * A paragraph's shots and a chapter's shots need not be contiguous in the storyboard
 * order: another paragraph's shots can sit between two of them. The envelope
 * (`start_frame` … `end_frame_exclusive`) then covers frames that belong to somebody
 * else, and reviewing the envelope would show shots the anchor never named. The
 * segments are the exact frames — each is a contiguous run of the target's own shots,
 * so no unrelated shot is inside any of them.
 */
export interface AnchorSegment {
  readonly start_frame: number;
  readonly end_frame_exclusive: number;
  /** The shots this segment covers, in storyboard order. */
  readonly shot_ids: readonly string[];
}

export interface ResolvedAnchor {
  readonly state: 'resolved';
  readonly anchor_id: string;
  readonly chapter_key: string | null;
  readonly chapter_ordinal: number | null;
  readonly paragraph_ids: readonly string[];
  readonly shot_ids: readonly string[];
  readonly scene_ids: readonly string[];
  readonly clip_ids: readonly string[];
  /**
   * The display envelope: from the target's first frame to its last. It may cover
   * frames between two segments that belong to other paragraphs — the segments below
   * are what a review must follow.
   */
  readonly start_frame: number;
  readonly end_frame_exclusive: number;
  /** The exact frames the target covers, as contiguous runs of its own shots. */
  readonly segments: readonly AnchorSegment[];
  /**
   * True when the anchor's **display envelope** moved.
   *
   * It compares only the two endpoints of the envelope — the observed
   * `observed_start_frame` / `observed_end_frame_exclusive` against the current
   * ones. It says nothing about the *exact* frames of the target: those are
   * `segments`, and a target whose segments drifted while its envelope stayed
   * put (the first and the last frame did not move, but the shots in between
   * did) is **not** reported by this flag. `same_source_digest` is the field
   * that says whether the source digest matches.
   */
  readonly envelope_relocated: boolean;
  /**
   * Whether the source digest matches: this compares the anchor's `source_digest`
   * with the index's, and nothing more.
   *
   * It does **not** establish that the anchor was made on the same revision, nor
   * that it was made on a different one: two different revisions can carry the same
   * source digest. The revision number is a separate fact (`revision`), and the
   * exact frames of the target are `segments`.
   */
  readonly same_source_digest: boolean;
}

export interface StaleAnchor {
  readonly state: 'stale';
  readonly anchor_id: string;
  readonly reason: AnchorStaleReason;
  readonly detail: string;
}

export type AnchorResolution = ResolvedAnchor | StaleAnchor;

/* -------------------------------------------------------------------------------------- */
/* The projection                                                                          */
/* -------------------------------------------------------------------------------------- */

const isText = (value: unknown): value is string => typeof value === 'string' && value.length > 0;
const isFrame = (value: unknown): value is number =>
  Number.isSafeInteger(value) && (value as number) >= 0;

function refuse(reason: ChapterIndexRefusalReason, detail: string): ChapterIndexResult {
  return { state: 'refused', reason, detail };
}

/**
 * The key of a declared chapter.
 *
 * A producer's own chapter id is used when there is one. Otherwise the key is a content
 * address over the chapter's ordered paragraph ids: it survives a reorder of the
 * chapters, and it changes exactly when the chapter's membership changes — which is the
 * moment the chapter stops being the chapter the anchor named.
 */
export function chapterKey(declaration: ChapterDeclaration): string {
  if (declaration.chapter_id !== undefined && declaration.chapter_id.length > 0) {
    return declaration.chapter_id;
  }
  // The ONE content address of a chapter membership. The package/gate writer uses the
  // same function, so a chapter-scoped package and the chapter it binds are the same
  // key by construction.
  return chapterKeyForParagraphs(declaration.paragraph_ids);
}

/**
 * The chapter declarations of the personal / research profile's own structure: the
 * outline's sections become the script's paragraphs one for one, so a section is the
 * smallest declared chapter unit of that profile. The caller passes the *outline*
 * sections; this module never reads a heading or a summary as an identity.
 */
export function chapterDeclarationsFromSections(
  sections: readonly { readonly section_id: string }[],
): ChapterDeclaration[] {
  return sections.map((section) => ({ paragraph_ids: [section.section_id] }));
}

/**
 * The chapter declarations of the research profile: the one chapter its run scope really
 * declares, `ResearchInputs.first_chapter_paragraph_ids`. The paragraphs the run scope
 * does not declare stay unassigned — they are not silently folded into a second
 * chapter.
 */
export function chapterDeclarationsFromResearchFirstChapter(
  firstChapterParagraphIds: readonly string[],
): ChapterDeclaration[] {
  return [{ paragraph_ids: [...firstChapterParagraphIds] }];
}

interface MutableShot {
  shot_id: string;
  paragraph_id: string;
  clip_ids: string[];
  start_frame: number;
  end_frame_exclusive: number;
  scene_id: string | null;
}

/**
 * Project one committed revision into a chapter index.
 *
 * The result is either an index or a refusal with a reason. It is never a partial index:
 * a revision whose ids are not unique cannot be located, so it is refused whole.
 */
export function buildChapterIndex(input: ChapterFactsInput): ChapterIndexResult {
  if (!input || typeof input !== 'object') return refuse('invalid_facts', 'No chapter facts');
  if (input.format !== undefined && input.format !== CHAPTER_FACTS_FORMAT) {
    return refuse('version_incompatible',
      `The facts are ${input.format}; this module reads ${CHAPTER_FACTS_FORMAT}`);
  }
  if (!isText(input.project_id) || !isText(input.snapshot_id) || !isText(input.source_digest)) {
    return refuse('invalid_facts', 'The facts name no project, snapshot or source digest');
  }
  if (!Number.isSafeInteger(input.revision) || input.revision < 0) {
    return refuse('invalid_facts', 'The facts carry no valid revision');
  }
  if (!Number.isSafeInteger(input.fps) || input.fps <= 0) {
    return refuse('invalid_facts', 'The facts carry no valid frame rate');
  }
  const script = input.script;
  const board = input.storyboard;
  if (!script || !Array.isArray(script.paragraphs)) {
    return refuse('source_missing', 'This revision has no script');
  }
  if (!board || !Array.isArray(board.shots)) {
    return refuse('source_missing', 'This revision has no storyboard');
  }

  /* The paragraph ids: the only stable content identity there is. */
  const paragraphIds: string[] = [];
  const paragraphIdSet = new Set<string>();
  for (const paragraph of script.paragraphs) {
    if (!paragraph || !isText(paragraph.paragraph_id)) {
      return refuse('invalid_facts', 'A script paragraph has no id');
    }
    if (paragraphIdSet.has(paragraph.paragraph_id)) {
      return refuse('duplicate_id', `The script names the paragraph ${paragraph.paragraph_id} twice`);
    }
    paragraphIdSet.add(paragraph.paragraph_id);
    paragraphIds.push(paragraph.paragraph_id);
  }

  /* The shots, in the storyboard's order: the frame layout is their accumulation. */
  const shots: MutableShot[] = [];
  const shotById = new Map<string, MutableShot>();
  let frame = 0;
  for (const shot of board.shots) {
    if (!shot || !isText(shot.shot_id)) {
      return refuse('invalid_facts', 'A storyboard shot has no id');
    }
    if (shotById.has(shot.shot_id)) {
      return refuse('duplicate_id', `The storyboard names the shot ${shot.shot_id} twice`);
    }
    if (!Number.isSafeInteger(shot.duration_frames) || shot.duration_frames <= 0) {
      return refuse('invalid_facts', `The shot ${shot.shot_id} has no positive duration`);
    }
    if (!paragraphIdSet.has(shot.paragraph_id)) {
      return refuse('source_missing', `The shot ${shot.shot_id} names the missing paragraph ${shot.paragraph_id}`);
    }
    const entry: MutableShot = {
      shot_id: shot.shot_id,
      paragraph_id: shot.paragraph_id,
      clip_ids: [],
      start_frame: frame,
      end_frame_exclusive: frame + shot.duration_frames,
      scene_id: null,
    };
    shots.push(entry);
    shotById.set(shot.shot_id, entry);
    frame += shot.duration_frames;
  }
  const frameCount = frame;

  /* The scenes: one scene binds one shot, and the binding is checked, not assumed. */
  const sceneShot = new Map<string, string>();
  for (const scene of board.explainer_scenes ?? []) {
    if (!scene || !isText(scene.scene_id)) {
      return refuse('invalid_facts', 'An explainer scene has no id');
    }
    if (sceneShot.has(scene.scene_id)) {
      return refuse('duplicate_id', `The storyboard names the scene ${scene.scene_id} twice`);
    }
    const shot = shotById.get(scene.shot_id);
    if (shot === undefined) {
      return refuse('source_missing', `The scene ${scene.scene_id} names the missing shot ${scene.shot_id}`);
    }
    if (shot.paragraph_id !== scene.paragraph_id) {
      return refuse('invalid_facts', `The scene ${scene.scene_id} and its shot disagree about the paragraph`);
    }
    if (shot.scene_id !== null) {
      return refuse('duplicate_id', `The shots ${shot.shot_id} and ${scene.scene_id} both bind it`);
    }
    sceneShot.set(scene.scene_id, shot.shot_id);
    shot.scene_id = scene.scene_id;
  }

  /* The consumer graph: the published frame intervals of the committed snapshot. */
  const consumers = input.consumers;
  if (consumers !== undefined) {
    if (!Array.isArray(consumers)) {
      return refuse('invalid_facts', 'The consumer graph is malformed');
    }
    const clipIds = new Set<string>();
    const visualCount = new Map<string, number>();
    for (const clip of consumers) {
      if (!clip || !isText(clip.clip_id)) {
        return refuse('invalid_facts', 'A native consumer has no clip id');
      }
      if (clipIds.has(clip.clip_id)) {
        return refuse('duplicate_id', `The native consumer graph names ${clip.clip_id} twice`);
      }
      clipIds.add(clip.clip_id);
      if (!isFrame(clip.start_frame) || !isFrame(clip.end_frame_exclusive)
        || clip.end_frame_exclusive <= clip.start_frame) {
        return refuse('invalid_facts', `The clip ${clip.clip_id} has no half-open frame range`);
      }
      if (clip.shot_id === null) {
        /* The whole-film consumer (the narration) has to cover the whole film. */
        if (clip.end_frame_exclusive !== frameCount) {
          return refuse('frame_conflict',
            `The whole-film consumer ${clip.clip_id} covers ${clip.end_frame_exclusive} frames, not the film's ${frameCount}`);
        }
        continue;
      }
      const shot = shotById.get(clip.shot_id);
      if (shot === undefined) {
        return refuse('source_missing', `The clip ${clip.clip_id} names the missing shot ${clip.shot_id}`);
      }
      if (clip.start_frame !== shot.start_frame || clip.end_frame_exclusive !== shot.end_frame_exclusive) {
        return refuse('frame_conflict',
          `The clip ${clip.clip_id} does not sit on the frame range the storyboard gives the shot ${clip.shot_id}`);
      }
      shot.clip_ids.push(clip.clip_id);
      if (clip.kind === 'visual') {
        visualCount.set(clip.shot_id, (visualCount.get(clip.shot_id) ?? 0) + 1);
      }
    }
    for (const shot of shots) {
      const count = visualCount.get(shot.shot_id) ?? 0;
      if (count === 0) {
        return refuse('source_missing', `The shot ${shot.shot_id} has no visual consumer in this revision`);
      }
      if (count > 1) {
        return refuse('duplicate_id', `The shot ${shot.shot_id} has ${count} visual consumers`);
      }
    }
  }

  /* The paragraphs: each one is the envelope of its own shots. */
  const paragraphEntries: {
    paragraph_id: string;
    chapter_key: string | null;
    shot_ids: string[];
    start_frame: number;
    end_frame_exclusive: number;
  }[] = [];
  for (const paragraphId of paragraphIds) {
    const own = shots.filter((shot) => shot.paragraph_id === paragraphId);
    if (own.length === 0) {
      return refuse('source_missing', `The paragraph ${paragraphId} has no shot in this revision`);
    }
    const first = own[0]!;
    const last = own[own.length - 1]!;
    paragraphEntries.push({
      paragraph_id: paragraphId,
      chapter_key: null,
      shot_ids: own.map((shot) => shot.shot_id),
      start_frame: first.start_frame,
      end_frame_exclusive: last.end_frame_exclusive,
    });
  }
  const paragraphById = new Map(paragraphEntries.map((entry) => [entry.paragraph_id, entry]));

  /* The declared chapters. */
  const declarations = input.chapters ?? [];
  if (!Array.isArray(declarations)) {
    return refuse('invalid_facts', 'The chapter declaration is malformed');
  }
  const chapters: ChapterEntry[] = [];
  const chapterKeys = new Set<string>();
  const chapterOfParagraph = new Map<string, string>();
  for (let ordinal = 0; ordinal < declarations.length; ordinal += 1) {
    const declaration = declarations[ordinal]!;
    if (!declaration || !Array.isArray(declaration.paragraph_ids) || declaration.paragraph_ids.length === 0) {
      return refuse('invalid_facts', 'A chapter declaration names no paragraph');
    }
    let key: string;
    try {
      key = chapterKey(declaration);
    } catch {
      return refuse('invalid_facts', 'A chapter declaration cannot be addressed');
    }
    if (chapterKeys.has(key)) {
      return refuse('duplicate_id', `Two chapters declare the key ${key}`);
    }
    chapterKeys.add(key);
    const ownParagraphs: string[] = [];
    for (const paragraphId of declaration.paragraph_ids) {
      if (!isText(paragraphId)) {
        return refuse('invalid_facts', 'A chapter names a paragraph without an id');
      }
      if (!paragraphIdSet.has(paragraphId)) {
        return refuse('source_missing', `The chapter names the missing paragraph ${paragraphId}`);
      }
      if (ownParagraphs.includes(paragraphId)) {
        return refuse('duplicate_id', `The chapter names the paragraph ${paragraphId} twice`);
      }
      const owner = chapterOfParagraph.get(paragraphId);
      if (owner !== undefined) {
        return refuse('ambiguous_membership',
          `The paragraph ${paragraphId} belongs to the chapters ${owner} and ${key}`);
      }
      chapterOfParagraph.set(paragraphId, key);
      ownParagraphs.push(paragraphId);
    }
    const ownShots = shots.filter((shot) => ownParagraphs.includes(shot.paragraph_id));
    const first = ownShots[0]!;
    const last = ownShots[ownShots.length - 1]!;
    let contiguous = true;
    for (let index = 1; index < ownShots.length; index += 1) {
      if (ownShots[index]!.start_frame !== ownShots[index - 1]!.end_frame_exclusive) {
        contiguous = false;
        break;
      }
    }
    chapters.push({
      chapter_key: key,
      ordinal,
      paragraph_ids: ownParagraphs,
      shot_ids: ownShots.map((shot) => shot.shot_id),
      scene_ids: ownShots.map((shot) => shot.scene_id).filter((id): id is string => id !== null),
      start_frame: first.start_frame,
      end_frame_exclusive: last.end_frame_exclusive,
      contiguous,
    });
  }
  for (const entry of paragraphEntries) {
    const key = chapterOfParagraph.get(entry.paragraph_id);
    if (key !== undefined) entry.chapter_key = key;
  }
  const paragraphs: ChapterParagraphEntry[] = paragraphEntries.map((entry) => ({ ...entry }));
  const unassigned = paragraphIds.filter((id) => !chapterOfParagraph.has(id));

  const index: ChapterIndex = {
    format: CHAPTER_INDEX_FORMAT,
    project_id: input.project_id,
    snapshot_id: input.snapshot_id,
    source_digest: input.source_digest,
    revision: input.revision,
    fps: input.fps,
    frame_count: frameCount,
    chapters,
    paragraphs,
    shots: shots.map((shot) => ({
      shot_id: shot.shot_id,
      paragraph_id: shot.paragraph_id,
      clip_ids: [...shot.clip_ids],
      start_frame: shot.start_frame,
      end_frame_exclusive: shot.end_frame_exclusive,
      scene_id: shot.scene_id,
    })),
    unassigned_paragraph_ids: unassigned,
    consumer_graph: consumers === undefined ? 'absent' : 'present',
  };
  return { state: 'ok', index };
}

/* -------------------------------------------------------------------------------------- */
/* The resolution                                                                          */
/* -------------------------------------------------------------------------------------- */

function stale(anchorId: string, reason: AnchorStaleReason, detail: string): StaleAnchor {
  return { state: 'stale', anchor_id: anchorId, reason, detail };
}

/**
 * The exact segments a run of shots covers: maximal contiguous runs of the shots
 * themselves, in storyboard order.
 *
 * Two shots are in the same segment when the second starts exactly where the first
 * ends. A shot of another paragraph in between therefore splits the run — the result
 * never covers a frame that belongs to somebody else.
 */
function segmentsOfShots(shots: readonly ChapterShotEntry[]): AnchorSegment[] {
  const segments: AnchorSegment[] = [];
  let run: ChapterShotEntry[] = [];
  const flush = (): void => {
    if (run.length === 0) return;
    const first = run[0]!;
    const last = run[run.length - 1]!;
    segments.push({
      start_frame: first.start_frame,
      end_frame_exclusive: last.end_frame_exclusive,
      shot_ids: run.map((shot) => shot.shot_id),
    });
    run = [];
  };
  for (const shot of shots) {
    const previous = run[run.length - 1];
    if (previous !== undefined && previous.end_frame_exclusive === shot.start_frame) {
      run.push(shot);
      continue;
    }
    flush();
    run = [shot];
  }
  flush();
  return segments;
}

/**
 * Resolve an anchor against a revision's index.
 *
 * The rules, in order:
 * 1. Another project's anchor is stale — it is never pointed at this project's film.
 * 2. A revision that could not be projected makes every anchor stale with that reason;
 *    a refusal is not silently downgraded to "not found".
 * 3. The target's id is looked up. Missing, duplicated or ambiguous ⇒ stale, never
 *    approximated.
 * 4. A sub-range inside the shot is applied to the shot's *current* start, so a moved
 *    shot carries its note with it. A sub-range that no longer fits the shot is stale.
 * 5. `envelope_relocated` reports the movement of the **display envelope only** — the two
 *    endpoints of the range. It is deliberately not a statement about the exact frames
 *    of the target: those are `segments`. A target whose segments drifted while its
 *    envelope stayed where it was (the first and the last frame did not move, the
 *    shots in between did) resolves with `envelope_relocated === false`; `same_source_digest`
 *    is the field that says whether the source digest matches.
 */
export function resolveAnchor(anchor: FeedbackAnchorFact, facts: ChapterIndexResult): AnchorResolution {
  if (!anchor || typeof anchor !== 'object' || !isText(anchor.anchor_id)) {
    return stale('', 'invalid_target', 'No anchor fact');
  }
  const anchorId = anchor.anchor_id;
  if (facts.state === 'refused') {
    return stale(anchorId, facts.reason, facts.detail);
  }
  const index = facts.index;
  if (anchor.project_id !== index.project_id) {
    return stale(anchorId, 'project_mismatch',
      `The anchor belongs to ${anchor.project_id}, not to ${index.project_id}`);
  }
  const target = anchor.target;
  if (!target || typeof target !== 'object') {
    return stale(anchorId, 'invalid_target', 'The anchor names no target');
  }
  /* The format is checked exactly: a target of another version is not this target. */
  if (target.format !== ANCHOR_TARGET_FORMAT) {
    return stale(anchorId, 'invalid_target',
      `The anchor target is ${String(target.format)}, not ${ANCHOR_TARGET_FORMAT}`);
  }

  const resolveRange = (
    shot: { readonly start_frame: number; readonly end_frame_exclusive: number },
    offsetStart: number | undefined,
    offsetEnd: number | undefined,
  ): { readonly start: number; readonly end: number } | StaleAnchor => {
    const duration = shot.end_frame_exclusive - shot.start_frame;
    const start = offsetStart ?? 0;
    const end = offsetEnd ?? duration;
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 0 || end <= start) {
      return stale(anchorId, 'invalid_target', 'The anchor carries no valid half-open sub-range');
    }
    if (end > duration) {
      return stale(anchorId, 'target_out_of_range',
        `The anchor's sub-range of ${end} frames no longer fits the shot's ${duration} frames`);
    }
    return { start: shot.start_frame + start, end: shot.start_frame + end };
  };

  const finish = (
    chapterKeyValue: string | null,
    paragraphIds: readonly string[],
    shotIds: readonly string[],
    sceneIds: readonly string[],
    clipIds: readonly string[],
    segments: readonly AnchorSegment[],
  ): AnchorResolution => {
    if (segments.length === 0) {
      return stale(anchorId, 'not_found', 'The anchor names no frames');
    }
    /* The envelope is the display range; the segments are the exact frames. */
    const start = segments[0]!.start_frame;
    const end = segments[segments.length - 1]!.end_frame_exclusive;
    /* The flag is envelope-scoped: only the two endpoints of the envelope are compared
     * with the observed ones. A target whose segments drifted inside a stable envelope
     * is not "envelope-relocated" by this measure — `segments` carries the exact frames and
     * `same_source_digest` says whether the source digest matches. */
    const envelopeRelocated = start !== anchor.observed_start_frame || end !== anchor.observed_end_frame_exclusive;
    const chapter = chapterKeyValue === null
      ? undefined
      : index.chapters.find((entry) => entry.chapter_key === chapterKeyValue);
    return {
      state: 'resolved',
      anchor_id: anchorId,
      chapter_key: chapterKeyValue,
      chapter_ordinal: chapter?.ordinal ?? null,
      paragraph_ids: [...paragraphIds],
      shot_ids: [...shotIds],
      scene_ids: [...sceneIds],
      clip_ids: [...clipIds],
      start_frame: start,
      end_frame_exclusive: end,
      segments: segments.map((segment) => ({
        start_frame: segment.start_frame,
        end_frame_exclusive: segment.end_frame_exclusive,
        shot_ids: [...segment.shot_ids],
      })),
      envelope_relocated: envelopeRelocated,
      same_source_digest: anchor.source_digest === index.source_digest,
    };
  };

  if (target.kind === 'chapter') {
    if (index.chapters.length === 0) {
      return stale(anchorId, 'chapter_partition_missing',
        'This revision declares no chapter, so no chapter can be named');
    }
    const chapter = index.chapters.find((entry) => entry.chapter_key === target.chapter_key);
    if (chapter === undefined) {
      return stale(anchorId, 'not_found',
        `This revision declares no chapter ${target.chapter_key}`);
    }
    const ownShots = chapter.shot_ids
      .map((shotId) => index.shots.find((shot) => shot.shot_id === shotId))
      .filter((shot): shot is ChapterShotEntry => shot !== undefined);
    return finish(chapter.chapter_key, chapter.paragraph_ids, chapter.shot_ids, chapter.scene_ids,
      ownShots.flatMap((shot) => shot.clip_ids),
      segmentsOfShots(ownShots));
  }

  if (target.kind === 'paragraph') {
    const paragraph = index.paragraphs.find((entry) => entry.paragraph_id === target.paragraph_id);
    if (paragraph === undefined) {
      return stale(anchorId, 'not_found',
        `This revision has no paragraph ${target.paragraph_id}`);
    }
    const own = index.shots.filter((shot) => shot.paragraph_id === paragraph.paragraph_id);
    return finish(paragraph.chapter_key, [paragraph.paragraph_id], own.map((shot) => shot.shot_id),
      own.map((shot) => shot.scene_id).filter((id): id is string => id !== null),
      own.flatMap((shot) => shot.clip_ids),
      segmentsOfShots(own));
  }

  if (target.kind === 'shot' || target.kind === 'scene') {
    const shot = target.kind === 'shot'
      ? index.shots.find((entry) => entry.shot_id === target.shot_id)
      : index.shots.find((entry) => entry.scene_id === target.scene_id);
    if (shot === undefined) {
      return stale(anchorId, 'not_found',
        target.kind === 'shot'
          ? `This revision has no shot ${target.shot_id}`
          : `This revision has no scene ${target.scene_id}`);
    }
    const range = resolveRange(shot, target.offset_start_frame, target.offset_end_frame_exclusive);
    if ('state' in range) return range;
    const paragraph = index.paragraphs.find((entry) => entry.paragraph_id === shot.paragraph_id);
    return finish(paragraph?.chapter_key ?? null, [shot.paragraph_id], [shot.shot_id],
      shot.scene_id === null ? [] : [shot.scene_id], shot.clip_ids,
      [{ start_frame: range.start, end_frame_exclusive: range.end, shot_ids: [shot.shot_id] }]);
  }

  return stale(anchorId, 'invalid_target', 'The anchor names an unknown kind of target');
}

/* -------------------------------------------------------------------------------------- */
/* Creating an anchor                                                                      */
/* -------------------------------------------------------------------------------------- */

/**
 * The anchors a selection names.
 *
 * A `Selection` (`src/contracts/agent-driven-types.ts`) names shots and a half-open
 * frame range. The range is cut against each named shot's own range, so every anchor
 * is exact — the intersection of two known ranges — and a shot the selection does not
 * really cover is skipped rather than approximated.
 *
 * A shot the selection names twice is one shot: the first occurrence wins, so the plan
 * does not depend on how often the selection happened to repeat it, and the repeat is
 * reported in `deduplicated_shot_ids` instead of being dropped silently.
 *
 * The selection's frames and the index's frames are the same frame space: the index's
 * space is the committed snapshot's native film, which is the space the created
 * workbench projection reports. A selection read in another space is refused.
 */
export interface SelectionFact {
  readonly shot_ids: readonly string[];
  readonly start_frame: number;
  readonly end_frame_exclusive: number;
}

export interface SelectionAnchorPlan {
  readonly targets: readonly FeedbackAnchorTarget[];
  readonly skipped_shot_ids: readonly string[];
  /** The shot ids the selection named twice; the first occurrence of each is the one used. */
  readonly deduplicated_shot_ids: readonly string[];
  readonly refused: string | null;
}

export function anchorTargetsFromSelection(
  selection: SelectionFact,
  index: ChapterIndex,
): SelectionAnchorPlan {
  if (!selection || !Array.isArray(selection.shot_ids)) {
    return { targets: [], skipped_shot_ids: [], deduplicated_shot_ids: [], refused: 'The selection names no shot' };
  }
  /* A shot named twice is one shot: the first occurrence wins, so the plan does not
     depend on how often the selection happened to repeat it. */
  const seen = new Set<string>();
  const shotIds: string[] = [];
  const duplicates: string[] = [];
  for (const shotId of selection.shot_ids) {
    if (seen.has(shotId)) {
      duplicates.push(shotId);
      continue;
    }
    seen.add(shotId);
    shotIds.push(shotId);
  }
  if (!isFrame(selection.start_frame) || !isFrame(selection.end_frame_exclusive)
    || selection.end_frame_exclusive <= selection.start_frame) {
    return {
      targets: [],
      skipped_shot_ids: [],
      deduplicated_shot_ids: duplicates,
      refused: 'The selection carries no half-open frame range',
    };
  }
  if (selection.end_frame_exclusive > index.frame_count) {
    return {
      targets: [],
      skipped_shot_ids: [...shotIds],
      deduplicated_shot_ids: duplicates,
      refused: `The selection reaches frame ${selection.end_frame_exclusive}, past the film's ${index.frame_count}`,
    };
  }
  const targets: FeedbackAnchorTarget[] = [];
  const skipped: string[] = [];
  for (const shotId of shotIds) {
    const shot = index.shots.find((entry) => entry.shot_id === shotId);
    if (shot === undefined) {
      skipped.push(shotId);
      continue;
    }
    const start = Math.max(selection.start_frame, shot.start_frame);
    const end = Math.min(selection.end_frame_exclusive, shot.end_frame_exclusive);
    if (end <= start) {
      skipped.push(shotId);
      continue;
    }
    targets.push({
      format: ANCHOR_TARGET_FORMAT,
      kind: 'shot',
      shot_id: shot.shot_id,
      offset_start_frame: start - shot.start_frame,
      offset_end_frame_exclusive: end - shot.start_frame,
    });
  }
  return { targets, skipped_shot_ids: skipped, deduplicated_shot_ids: duplicates, refused: null };
}

/**
 * Make an anchor fact on the revision the index was built from.
 *
 * An anchor can only be made on a target that resolves *now*: an anchor on a target
 * that is already gone would be a note about nothing.
 */
export function feedbackAnchorFact(input: {
  readonly anchor_id: string;
  readonly body: string;
  readonly created_at: string;
  readonly target: FeedbackAnchorTarget;
  readonly index: ChapterIndex;
}): { readonly state: 'ok'; readonly anchor: FeedbackAnchorFact } | {
  readonly state: 'refused';
  readonly reason: AnchorStaleReason;
  readonly detail: string;
} {
  const anchorId = input.anchor_id;
  if (!isText(anchorId)) {
    return { state: 'refused', reason: 'invalid_target', detail: 'The anchor has no id' };
  }
  const resolution = resolveAnchor({
    anchor_id: anchorId,
    project_id: input.index.project_id,
    snapshot_id: input.index.snapshot_id,
    source_digest: input.index.source_digest,
    revision: input.index.revision,
    target: input.target,
    observed_start_frame: 0,
    observed_end_frame_exclusive: 0,
    body: input.body,
    state: 'open',
    created_at: input.created_at,
  }, { state: 'ok', index: input.index });
  if (resolution.state === 'stale') {
    return { state: 'refused', reason: resolution.reason, detail: resolution.detail };
  }
  return {
    state: 'ok',
    anchor: {
      anchor_id: anchorId,
      project_id: input.index.project_id,
      snapshot_id: input.index.snapshot_id,
      source_digest: input.index.source_digest,
      revision: input.index.revision,
      target: input.target,
      observed_start_frame: resolution.start_frame,
      observed_end_frame_exclusive: resolution.end_frame_exclusive,
      body: input.body,
      state: 'open',
      created_at: input.created_at,
    },
  };
}
