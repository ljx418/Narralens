import { useEffect, useRef, useState } from "react";
import type { AgentWorkbenchClient } from "../agent-workbench-client.js";
import type {
  ChapterIndexRead,
  ChapterParagraphEntry,
  ChapterShotEntry,
  FeedbackAnchorTarget,
} from "../../contracts/agent-driven-types.js";
import { CHAPTER_INDEX_REFUSAL_LABEL, reasonLabel } from "./feedback-labels.js";

/**
 * NL-013 D-05/D-06 · the chapter locator.
 *
 * The directory is the Host's own reading of the committed bytes: it comes from
 * `chapter.index.read` and nothing here adds a chapter, a paragraph, a shot or a frame
 * range of its own. Five rules shape it:
 *
 * - **The Host names the directory.** The caller names the run; the chapters, the
 *   paragraphs, the shots, the scenes and the frame ranges are what the Host answered.
 *   A refusal is shown as a refusal with its reason — there is no empty directory here
 *   when the Host refused to build one.
 * - **A target is an identity, not a position.** The picked target carries the chapter
 *   key, the paragraph id, the shot id or the scene id — the stable identity of the
 *   thing that was picked. It is never built from an array position and never from the
 *   nearest neighbour.
 * - **A target that no chapter declares is still a target.** A revision may declare no
 *   chapter at all, and even a revision that declares some leaves paragraphs, shots and
 *   scenes unassigned. The Host resolves those by their own id, so hiding them would
 *   make a valid target unreachable. They are shown apart from the chapters, with the
 *   Host's own ids and the Host's own frames — no chapter is invented for them.
 * - **Nothing is read before it is asked for.** The directory is read when the creator
 *   opens it, and can be read again; it is never fetched on mount.
 * - **A failure keeps what is on screen.** A refused read leaves the shown directory in
 *   place and names the reason.
 * - **The selection is handed out, not applied.** The locator reports the target; the
 *   Host binds it, checks it against the current revision and refuses it when it names
 *   nothing of this revision.
 */

/** The one client method this locator needs. */
export interface ChapterLocatorClientMethods {
  readChapterIndex(runId: string, signal?: AbortSignal): Promise<ChapterIndexRead>;
}

/**
 * The client this locator needs, expressed as the `Pick` of `AgentWorkbenchClient`.
 *
 * The `& keyof AgentWorkbenchClient` guard keeps the `Pick` compiling while the method
 * is still MAIN's to add: the declared method shape below is what the locator calls.
 */
export type ChapterLocatorClient =
  Pick<AgentWorkbenchClient, "readChapterIndex" & keyof AgentWorkbenchClient>
  & ChapterLocatorClientMethods;

export interface ChapterLocatorProps {
  /** The workbench client, narrowed to the chapter-index read. */
  readonly client: ChapterLocatorClient;
  /** The run whose committed chapters are read. */
  readonly runId: string;
  /** The target that is currently picked, if any. */
  readonly selected?: FeedbackAnchorTarget | null;
  /** Called with the picked target. The locator never anchors anything itself. */
  readonly onSelect?: (target: FeedbackAnchorTarget) => void;
  /**
   * Where the creator is looking right now.
   *
   * This is the workbench's own selection and its own preview frame — never a range the
   * locator invents. A picked shot or scene carries the half-open sub-range inside it,
   * counted from that entity's own first frame, so the sub-range travels with the
   * entity when the shot moves.
   */
  readonly frameScope?: ChapterLocatorFrameScope | null;
}

/** The workbench's own selection and preview frame, as the locator sees them. */
export interface ChapterLocatorFrameScope {
  /** The half-open frame range the operator has selected, if any. */
  readonly selection: { readonly start_frame: number; readonly end_frame_exclusive: number } | null;
  /** The frame the preview is parked on, if a preview is open. */
  readonly preview_frame: number | null;
}

/**
 * The half-open sub-range of one entity, counted from that entity's own first frame.
 *
 * The range is the intersection of two ranges that both exist: the entity's own range
 * and the operator's selection. When there is no selection, the preview frame names a
 * single frame of the entity. When neither fits, there is no sub-range and the whole
 * entity is the target.
 */
function subRangeOf(
  base: number,
  limit: number,
  scope: ChapterLocatorFrameScope | null,
): { readonly start: number; readonly end: number } | null {
  if (scope === null) return null;
  const selected = scope.selection;
  if (selected !== null) {
    const start = Math.max(base, selected.start_frame);
    const end = Math.min(limit, selected.end_frame_exclusive);
    if (end > start) return { start: start - base, end: end - base };
    return null;
  }
  const frame = scope.preview_frame;
  if (frame !== null && frame >= base && frame < limit) {
    return { start: frame - base, end: frame - base + 1 };
  }
  return null;
}

const TARGET_FORMAT = "narralens.feedback-anchor-target@1";

/** The identity of a picked target, as one line. The identity, never a position. */
function describeTarget(target: FeedbackAnchorTarget): string {
  if (target.kind === "chapter") return `章节 ${target.chapter_key}`;
  if (target.kind === "paragraph") return `段落 ${target.paragraph_id}`;
  const sub =
    target.offset_start_frame === undefined && target.offset_end_frame_exclusive === undefined
      ? ""
      : `（段内 ${target.offset_start_frame ?? 0}–${target.offset_end_frame_exclusive ?? "?"} 帧）`;
  if (target.kind === "shot") return `镜头 ${target.shot_id}${sub}`;
  return `场景 ${target.scene_id}${sub}`;
}

function describeFailure(reason: unknown): string {
  if (reason instanceof Error && reason.message !== "") return reason.message;
  if (typeof reason === "string" && reason !== "") return reason;
  return "未知原因";
}

/**
 * One shot of the directory, with the scene it binds.
 *
 * A scene has no entry of its own in the index: the Host binds one scene to one shot
 * and measures a scene's frames inside that shot. The frames shown next to the scene
 * are therefore the frames of the shot the Host itself binds it to — the Host's own
 * numbers, never a range the browser worked out for itself.
 */
function ShotEntry(props: {
  readonly shot: ChapterShotEntry;
  readonly onPickShot: (shotId: string) => void;
  readonly onPickScene: (sceneId: string) => void;
}): React.JSX.Element {
  const { shot, onPickShot, onPickScene } = props;
  return (
    <li data-nl-shot={shot.shot_id}>
      <span>
        镜头 {shot.shot_id} · 帧 {shot.start_frame}–{shot.end_frame_exclusive}
        {shot.scene_id === null ? "" : ` · 场景 ${shot.scene_id}`}
      </span>
      <button type="button" data-nl-shot-pick={shot.shot_id} onClick={() => onPickShot(shot.shot_id)}>
        选择本镜头
      </button>
      {shot.scene_id === null ? null : (
        <button
          type="button"
          data-nl-scene={shot.scene_id}
          data-nl-scene-pick={shot.scene_id}
          onClick={() => onPickScene(shot.scene_id as string)}
        >
          选择本场景
        </button>
      )}
    </li>
  );
}

export function ChapterLocator(props: ChapterLocatorProps) {
  const { client, runId, selected = null, onSelect, frameScope = null } = props;
  const [index, setIndex] = useState<ChapterIndexRead | null>(null);
  const [reading, setReading] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);

  const mounted = useRef(true);
  const abort = useRef<AbortController | null>(null);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      abort.current?.abort();
    };
  }, []);

  const read = async (): Promise<void> => {
    abort.current?.abort();
    const controller = new AbortController();
    abort.current = controller;
    setReading(true);
    setFailure(null);
    try {
      const answer = await client.readChapterIndex(runId, controller.signal);
      if (!mounted.current || controller.signal.aborted) return;
      setIndex(answer);
    } catch (reason) {
      if (!mounted.current || controller.signal.aborted) return;
      setFailure(describeFailure(reason));
    } finally {
      if (mounted.current && !controller.signal.aborted) setReading(false);
    }
  };

  const pick = (target: FeedbackAnchorTarget): void => {
    onSelect?.(target);
  };

  const ready = index !== null && index.status === "ready" ? index : null;
  const refused = index !== null && index.status === "refused" ? index : null;

  /**
   * Pick a shot, with the sub-range the operator is looking at.
   *
   * The sub-range is counted from the shot's own first frame, so it stays inside the
   * shot when the shot moves. The Host measures it the same way and refuses it when it
   * no longer fits; the browser never widens a range to make it fit.
   */
  const pickShot = (shotId: string): void => {
    const shot = ready?.index.shots.find((entry) => entry.shot_id === shotId);
    if (shot === undefined) {
      pick({ format: TARGET_FORMAT, kind: "shot", shot_id: shotId });
      return;
    }
    const sub = subRangeOf(shot.start_frame, shot.end_frame_exclusive, frameScope ?? null);
    pick({
      format: TARGET_FORMAT,
      kind: "shot",
      shot_id: shotId,
      ...(sub === null ? {} : { offset_start_frame: sub.start, offset_end_frame_exclusive: sub.end }),
    });
  };

  /**
   * Pick a scene, with the sub-range the operator is looking at.
   *
   * The Host measures a scene's sub-range inside the scene's FIRST shot, so the browser
   * measures it there too — the two must never disagree about which frames are meant.
   */
  const pickScene = (sceneId: string): void => {
    const first = ready?.index.shots.find((entry) => entry.scene_id === sceneId);
    if (first === undefined) {
      pick({ format: TARGET_FORMAT, kind: "scene", scene_id: sceneId });
      return;
    }
    const sub = subRangeOf(first.start_frame, first.end_frame_exclusive, frameScope ?? null);
    pick({
      format: TARGET_FORMAT,
      kind: "scene",
      scene_id: sceneId,
      ...(sub === null ? {} : { offset_start_frame: sub.start, offset_end_frame_exclusive: sub.end }),
    });
  };

  /**
   * The targets that no declared chapter owns.
   *
   * The index is the Host's own reading of the committed bytes, and it says which
   * paragraph belongs to which chapter (`chapter_key`) and which shot belongs to which
   * paragraph (`paragraph_id`). A paragraph whose chapter is not one this revision
   * declares belongs to no chapter — and a shot of such a paragraph, and the scene the
   * Host binds to that shot, belong to no chapter either.
   *
   * Those targets are legal: the Host resolves a paragraph, a shot and a scene by their
   * own id, whatever chapter they sit in. They are shown with the Host's own ids and
   * the Host's own frames. What is NOT done here is giving them a chapter: an
   * unassigned paragraph stays unassigned, and nothing is moved into a chapter that
   * the Host did not declare.
   */
  const chapterKeys = new Set((ready?.index.chapters ?? []).map((chapter) => chapter.chapter_key));
  const paragraphById = new Map((ready?.index.paragraphs ?? []).map((paragraph) => [paragraph.paragraph_id, paragraph]));
  const isInChapter = (paragraph: ChapterParagraphEntry | undefined): boolean =>
    paragraph !== undefined && paragraph.chapter_key !== null && chapterKeys.has(paragraph.chapter_key);
  const unassignedParagraphs = (ready?.index.paragraphs ?? []).filter((paragraph) => !isInChapter(paragraph));
  const unassignedShots = (ready?.index.shots ?? []).filter(
    (shot) => !isInChapter(paragraphById.get(shot.paragraph_id)),
  );
  const unassignedParagraphIds = new Set(unassignedParagraphs.map((paragraph) => paragraph.paragraph_id));
  /** The shots whose paragraph the index does not name at all: shown on their own. */
  const shotsWithoutParagraph = unassignedShots.filter((shot) => !unassignedParagraphIds.has(shot.paragraph_id));

  return (
    <section className="nl-chapter-locator m5-section" aria-label="章节目录">
      <header>
        <h3>章节目录</h3>
        <button type="button" onClick={() => void read()} disabled={reading}>
          {reading ? "正在读取章节目录…" : index === null ? "读取章节目录" : "重新读取章节目录"}
        </button>
      </header>

      {failure === null ? null : (
        <p role="alert" data-nl-chapter-read-failure="true">
          读取章节目录失败：{failure}。已保留当前显示，可用“重新读取章节目录”重试。
        </p>
      )}

      {refused === null ? null : (
        <p role="status" data-nl-chapter-refused={refused.reason}>
          Host 拒绝了本次章节目录：{reasonLabel(refused.reason, CHAPTER_INDEX_REFUSAL_LABEL)}（{refused.reason}）。
          这里不会显示推测出来的章节。
        </p>
      )}

      {ready === null ? null : (
        <div data-nl-chapter-index="true">
          <p className="nl-muted">
            目录来自已提交版本：修订 {ready.project_revision} · 快照 {ready.snapshot_id}。
          </p>
          {ready.index.chapters.length === 0 ? (
            <p className="nl-muted" data-nl-chapter-empty="true">
              这一轮没有声明任何章节：不会显示任何章节。
            </p>
          ) : (
            <ol className="nl-chapter-list">
              {ready.index.chapters.map((chapter) => (
                <li key={chapter.chapter_key} data-nl-chapter={chapter.chapter_key}>
                  <div>
                    <span>
                      第 {chapter.ordinal + 1} 章 · {chapter.chapter_key}
                    </span>
                    <button
                      type="button"
                      data-nl-chapter-pick={chapter.chapter_key}
                      onClick={() =>
                        pick({
                          format: TARGET_FORMAT,
                          kind: "chapter",
                          chapter_key: chapter.chapter_key,
                        })
                      }
                    >
                      选择本章
                    </button>
                  </div>
                  <ul>
                    {ready.index.paragraphs
                      .filter((paragraph) => paragraph.chapter_key === chapter.chapter_key)
                      .map((paragraph) => (
                        <li key={paragraph.paragraph_id} data-nl-paragraph={paragraph.paragraph_id}>
                          <span>
                            段落 {paragraph.paragraph_id} · 帧 {paragraph.start_frame}–{paragraph.end_frame_exclusive}
                          </span>
                          <button
                            type="button"
                            data-nl-paragraph-pick={paragraph.paragraph_id}
                            onClick={() =>
                              pick({
                                format: TARGET_FORMAT,
                                kind: "paragraph",
                                paragraph_id: paragraph.paragraph_id,
                              })
                            }
                          >
                            选择本段
                          </button>
                          <ul>
                            {ready.index.shots
                              .filter((shot) => shot.paragraph_id === paragraph.paragraph_id)
                              .map((shot) => (
                                <ShotEntry
                                  key={shot.shot_id}
                                  shot={shot}
                                  onPickShot={pickShot}
                                  onPickScene={pickScene}
                                />
                              ))}
                          </ul>
                        </li>
                      ))}
                  </ul>
                </li>
              ))}
            </ol>
          )}

          {/* The targets that no declared chapter owns. They are shown apart from the
              chapters and keep their own ids and their own frames; no chapter is
              invented for them and none of them is moved into one. */}
          {unassignedParagraphs.length === 0 && shotsWithoutParagraph.length === 0 ? null : (
            <section className="nl-unassigned-list" aria-label="未归属目标" data-nl-unassigned="true">
              <h4>未归属的目标</h4>
              <p className="nl-muted">
                这些段落、镜头和场景不属于任何已声明的章节，但它们仍然是当前已提交版本里的合法目标：
                身份和帧区间都来自 Host 的目录，这里不会给它们编造一个章节。
              </p>
              <ul>
                {unassignedParagraphs.map((paragraph) => (
                  <li key={paragraph.paragraph_id} data-nl-paragraph={paragraph.paragraph_id}>
                    <span>
                      段落 {paragraph.paragraph_id} · 帧 {paragraph.start_frame}–{paragraph.end_frame_exclusive}
                    </span>
                    <button
                      type="button"
                      data-nl-paragraph-pick={paragraph.paragraph_id}
                      onClick={() =>
                        pick({
                          format: TARGET_FORMAT,
                          kind: "paragraph",
                          paragraph_id: paragraph.paragraph_id,
                        })
                      }
                    >
                      选择本段
                    </button>
                    <ul>
                      {unassignedShots
                        .filter((shot) => shot.paragraph_id === paragraph.paragraph_id)
                        .map((shot) => (
                          <ShotEntry
                            key={shot.shot_id}
                            shot={shot}
                            onPickShot={pickShot}
                            onPickScene={pickScene}
                          />
                        ))}
                    </ul>
                  </li>
                ))}
                {shotsWithoutParagraph.map((shot) => (
                  <ShotEntry key={shot.shot_id} shot={shot} onPickShot={pickShot} onPickScene={pickScene} />
                ))}
              </ul>
            </section>
          )}
        </div>
      )}

      <p className="nl-muted" data-nl-chapter-selected={selected === null ? "none" : selected.kind}>
        {selected === null ? "尚未选择目标。" : `已选择：${describeTarget(selected)}`}
      </p>
    </section>
  );
}
