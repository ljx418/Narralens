/**
 * NL-013 B4 · the anchor target that names only ONE endpoint, at the Host's write/read
 * layer, and what the browser makes of what the Host persisted.
 *
 * The wire makes each offset of a shot/scene target independently optional, and the
 * Host resolves a missing start as 0 and a missing end as the bound shot's duration.
 * A target that therefore carries only `offset_start_frame` — or only
 * `offset_end_frame_exclusive` — is a LEGAL target that the Host accepts, stores and
 * gives back. The browser must be able to read it back: the omitted endpoint stays
 * omitted there too, because the Host is the authority that resolves it, not the
 * browser.
 *
 * What is REAL here: the `RevisionStore` on a real SQLite file, the frozen CP-A0
 * schema with the real NL-013 namespace on top of it, the real
 * `ProductSqliteRepository` on the same connection, the real `Nl013FeedbackService`
 * (the class the Host's route handlers call) and the real `chapter-index` projection
 * over the real NL-007 product artifact.
 *
 * What is NOT exercised here: the HTTP route end-to-end wiring, the MCP tools, a
 * running Host and a browser. The browser appears only as its own DTO decoder — the
 * last boundary before a creator sees the answer — reading back the exact JSON the
 * Host stored. That is a decoder proof, not an end-to-end acceptance.
 *
 * This file is deliberately self-contained: it does not import the harness of the
 * workflow test, so the two can move independently.
 */

import { describe, it, expect } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { RevisionStore } from "../../../src/host/projects/revision-store.js";
import { ProductSqliteRepository } from "../../../src/host/agent-driven/product-sqlite-repository.js";
import { applyAgentSchema } from "../../../src/host/agent-driven/agent-schema.js";
import { enableNl013FeedbackSchema } from "../../../src/host/agent-driven/nl013-feedback-store.js";
import {
  Nl013FeedbackService,
  type Nl013Principal,
} from "../../../src/host/agent-driven/nl013-feedback-service.js";
import type {
  ChapterFactsProvider,
  PreparedChapterFacts,
} from "../../../src/host/agent-driven/nl013-chapter-facts.js";
import { ProductError } from "../../../src/host/creative/trusted-context.js";
import { preparedSourceConsumerGraph } from "../../../src/host/agent-driven/created-source-publisher.js";
import {
  CHAPTER_FACTS_FORMAT,
  chapterDeclarationsFromResearchFirstChapter,
  type ChapterFactsInput,
} from "../../../src/host/agent-driven/chapter-index.js";
import type {
  ExplainerScene,
  FeedbackAnchorTarget,
  Storyboard,
} from "../../../src/contracts/agent-driven-types.js";
import { NL013_BOARD, NL013_SCRIPT } from "../fixtures/nl013-chapter-board.js";
import { readFeedbackAnchorTarget } from "../../../src/app/feedback-contract.js";

const PROJECT = "project_nl013singleoff";
const RUN = "run_nl013singleoff";
const OWNER: Nl013Principal = { principal_id: "owner", channel: "trusted_ui" };
const TARGET_FORMAT = "narralens.feedback-anchor-target@1" as const;
/** The one chapter the research profile declares: the first three paragraphs. */
const CHAPTER_ONE = ["p-nl007-c01", "p-nl007-c02", "p-nl007-c03"];
/** The shot of the real NL-007 board this file anchors on. */
const SHOT = "shot-nl007-c02";
/** The scene the storyboard binds to that shot. */
const SCENE = "scene-nl007-c02-clock";

interface Shot {
  readonly shot_id: string;
  readonly paragraph_id: string;
  readonly asset_id: string | null;
  readonly concept_text: string;
  duration_frames: number;
}

/** The state of the "committed" board. */
interface BoardState {
  snapshot_id: string;
  source_digest: string;
  revision: number;
  shots: Shot[];
}

/** The scenes of the board that still bind a shot of the current board. */
function scenesOf(shots: readonly Shot[]): {
  scene_id: string;
  shot_id: string;
  paragraph_id: string;
}[] {
  return NL013_BOARD.scenes
    .filter((scene) => shots.some((shot) => shot.shot_id === scene.shot_id))
    .map((scene) => ({
      scene_id: scene.scene_id,
      shot_id: scene.shot_id,
      paragraph_id: scene.paragraph_id,
    }));
}

/** The real producer's consumer membership of a board. */
function consumersOf(shots: readonly Shot[]): NonNullable<ChapterFactsInput["consumers"]> {
  const scenes = scenesOf(shots);
  const board = {
    kind: "storyboard",
    fps: 30,
    shots: shots.map((shot) => ({ ...shot })),
    explainer_scenes: scenes as unknown as ExplainerScene[],
  } as unknown as Storyboard;
  const clipIds = [
    ...shots.flatMap((shot) => [
      `shot-${shot.shot_id}`,
      ...(shot.asset_id !== null &&
      (shot.concept_text !== "" || scenes.some((scene) => scene.shot_id === shot.shot_id))
        ? [`concept-${shot.shot_id}`]
        : []),
    ]),
    "narration",
  ];
  return preparedSourceConsumerGraph(
    {
      format: "narralens.staged-native-draft@1",
      project_id: PROJECT,
      clip_ids: clipIds,
      fps: { num: 30, den: 1 },
      frame_count: shots.reduce((total, shot) => total + shot.duration_frames, 0),
      subtitles: [],
      assets: [],
      plan_digest: "0".repeat(64),
    },
    { storyboard: board, narration_asset_id: "voice-nl013" },
  ).clips;
}

/** The facts of the current board, in the shape the production provider produces. */
function factsOf(projectId: string, board: BoardState): ChapterFactsInput {
  const shots = board.shots.map((shot) => ({ ...shot }));
  return {
    format: CHAPTER_FACTS_FORMAT,
    project_id: projectId,
    snapshot_id: board.snapshot_id,
    source_digest: board.source_digest,
    revision: board.revision,
    fps: 30,
    script: {
      paragraphs: NL013_SCRIPT.paragraphs
        .filter((paragraph) => shots.some((shot) => shot.paragraph_id === paragraph.paragraph_id))
        .map((paragraph) => ({ paragraph_id: paragraph.paragraph_id })),
    },
    storyboard: {
      shots: shots.map((shot) => ({
        shot_id: shot.shot_id,
        paragraph_id: shot.paragraph_id,
        duration_frames: shot.duration_frames,
      })),
      explainer_scenes: scenesOf(shots),
    },
    consumers: consumersOf(shots),
    chapters: chapterDeclarationsFromResearchFirstChapter(
      CHAPTER_ONE.filter((paragraphId) =>
        shots.some((shot) => shot.paragraph_id === paragraphId),
      ),
    ),
  };
}

interface Harness {
  readonly service: Nl013FeedbackService;
  readonly board: BoardState;
  /** The stored fact row, read from the database itself. */
  row(feedbackId: string): Record<string, unknown> | null;
  /** Closes the database and removes the files. */
  dispose(): Promise<void>;
}

/**
 * The production Host pieces over one real database.
 *
 * The facts provider is the production seam: the service asks for the committed facts
 * of a run and gets the real NL-007 board, the real producer's consumer graph and the
 * real chapter declaration.
 */
async function harness(): Promise<Harness> {
  const root = await mkdtemp(join(tmpdir(), "narralens-nl013-single-"));
  const path = join(root, "host.sqlite");
  const revisions = new RevisionStore(path);
  const repository = new ProductSqliteRepository(revisions);
  const board: BoardState = {
    snapshot_id: "b0a635de00f1b4d6985ab47fa39c26c74de5973bc56d2fde8a0e2fe847a32211",
    source_digest: "deb8d69a668e8b5b252a0213742bb427c440d307946783e97ec41f788342eb78",
    revision: 1,
    shots: NL013_BOARD.shots.map((shot) => ({
      shot_id: shot.shot_id,
      paragraph_id: shot.paragraph_id,
      asset_id: shot.asset_id,
      concept_text: shot.concept_text,
      duration_frames: shot.duration_frames,
    })),
  };

  revisions.compose((db) => {
    applyAgentSchema(db);
    const at = "2026-12-10T00:00:00.000Z";
    db.prepare("INSERT INTO project_state(project_id,revision,updated_at) VALUES(?,1,?)").run(PROJECT, at);
    db.prepare(
      `INSERT INTO cp_a0_template_version(template_id,version,parent_version,execution_digest,capability_id,capability_version,definition_json,created_at)
       VALUES('local-short-film',1,NULL,'b70615d5ad4246caac7d0e770022429de5826831b222447e4be7637e4a07ca32','clip.prepare','1','{}',?)`,
    ).run(at);
    db.prepare(
      `INSERT INTO cp_a0_run(project_id,run_id,run_scope_digest,template_id,template_version,current_plan_version,state,scope_json,checkpoint_json,created_at)
       VALUES(?,?,?,'local-short-film',1,1,'ready','{}','{}',?)`,
    ).run(PROJECT, RUN, "c".repeat(64), at);
    db.prepare(
      `INSERT INTO active_commit(project_id,revision,snapshot_id,source_digest,engine,transaction_id,created_at)
       VALUES(?,?,?,?,'openfilm',?,?)`,
    ).run(PROJECT, board.revision, board.snapshot_id, board.source_digest, `txn_${board.revision}`, at);
    enableNl013FeedbackSchema(db);
  });

  const provider: ChapterFactsProvider = {
    prepare: async (projectId: string): Promise<PreparedChapterFacts> => ({
      facts: factsOf(projectId, board),
      release: () => undefined,
    }),
  };

  const service = new Nl013FeedbackService({
    repository,
    revisions,
    facts: provider,
    assertOwner: (projectId: string, principalId: string) => {
      if (principalId !== OWNER.principal_id) throw new ProductError("NOT_FOUND", "No owned committed project");
    },
  });

  const row = (feedbackId: string): Record<string, unknown> | null =>
    revisions.compose((db) => {
      const handle = db as { prepare: (sql: string) => { get: (...args: unknown[]) => unknown } };
      const found = handle
        .prepare("SELECT * FROM nl013_feedback_fact WHERE project_id=? AND feedback_id=?")
        .get(PROJECT, feedbackId);
      return (found ?? null) as Record<string, unknown> | null;
    }) as Record<string, unknown> | null;

  return {
    service,
    board,
    row,
    dispose: async () => {
      try {
        revisions.close();
      } catch {
        /* already closed */
      }
      await rm(root, { recursive: true, force: true });
    },
  };
}

/** The request a creator sends, bound to the revision that is current. */
function createRequest(
  board: BoardState,
  body: string,
  key: string,
  target: FeedbackAnchorTarget,
) {
  return {
    meta: { idempotency_key: key, correlation_id: key },
    project_id: PROJECT,
    run_id: RUN,
    snapshot_id: board.snapshot_id,
    source_digest: board.source_digest,
    revision: board.revision,
    target,
    body,
  };
}

/** The duration of the anchored shot, in frames: the Host's own number. */
function shotDuration(board: BoardState): number {
  const shot = board.shots.find((entry) => entry.shot_id === SHOT);
  if (shot === undefined) throw new Error(`the board has no ${SHOT}`);
  return shot.duration_frames;
}

describe("NL-013 B4 · the anchor target that names only one endpoint", () => {
  it("writes a target that names only the start, stores it as it is, and reads it back", async () => {
    const host = await harness();
    try {
      const target = {
        format: TARGET_FORMAT,
        kind: "shot" as const,
        shot_id: SHOT,
        offset_start_frame: 10,
      };
      const created = await host.service.createFeedback(
        createRequest(host.board, "只写了起点。", "nl013-single-start", target),
        OWNER,
      );
      const feedbackId = created.item.feedback.feedback_id;

      /* The Host did not complete the range on the way in: the answer carries the
         target exactly as it was asked for. */
      expect(created.item.feedback.target).toEqual(target);
      expect(Object.prototype.hasOwnProperty.call(created.item.feedback.target, "offset_end_frame_exclusive")).toBe(false);

      /* The Host's default resolution is the authority: a missing end is the bound
         shot's duration, so the observed range is [start+10, start+duration). */
      const observed = created.item.feedback;
      expect(observed.observed_end_frame_exclusive - observed.observed_start_frame).toBe(shotDuration(host.board) - 10);

      /* The stored JSON is the original target — one endpoint, not two. */
      const stored = JSON.parse(String(host.row(feedbackId)!["target_json"]));
      expect(stored).toEqual(target);

      /* The read gives the same fact back. */
      const read = await host.service.readFeedback({ project_id: PROJECT }, OWNER);
      expect(read.items.length).toBe(1);
      expect(read.items[0]!.item.feedback.target).toEqual(target);
      expect(read.items[0]!.item.feedback.feedback_id).toBe(feedbackId);

      /* And the browser's own decoder reads the Host's stored JSON without refusing
         it and without inventing the endpoint the Host left out. */
      expect(readFeedbackAnchorTarget(stored)).toEqual(target);

      /* The resolve round trip carries the same fact: the original target is never
         rewritten by the resolution. */
      const resolved = await host.service.resolveFeedback(
        {
          meta: { idempotency_key: "nl013-single-start-resolve", correlation_id: "nl013-single-start-resolve" },
          project_id: PROJECT,
          feedback_id: feedbackId,
          resolution_note: "记下了。",
        },
        OWNER,
      );
      expect(resolved.item.feedback.target).toEqual(target);
      expect(readFeedbackAnchorTarget(stored)).toEqual(target);
    } finally {
      await host.dispose();
    }
  }, 60000);

  it("writes a target that names only the end, stores it as it is, and reads it back", async () => {
    const host = await harness();
    try {
      const target = {
        format: TARGET_FORMAT,
        kind: "shot" as const,
        shot_id: SHOT,
        offset_end_frame_exclusive: 20,
      };
      const created = await host.service.createFeedback(
        createRequest(host.board, "只写了终点。", "nl013-single-end", target),
        OWNER,
      );
      const feedbackId = created.item.feedback.feedback_id;

      expect(created.item.feedback.target).toEqual(target);
      expect(Object.prototype.hasOwnProperty.call(created.item.feedback.target, "offset_start_frame")).toBe(false);

      /* A missing start is 0: the observed range starts at the shot's own first frame. */
      const observed = created.item.feedback;
      expect(observed.observed_end_frame_exclusive - observed.observed_start_frame).toBe(20);

      const stored = JSON.parse(String(host.row(feedbackId)!["target_json"]));
      expect(stored).toEqual(target);

      const read = await host.service.readFeedback({ project_id: PROJECT }, OWNER);
      expect(read.items[0]!.item.feedback.target).toEqual(target);
      expect(readFeedbackAnchorTarget(stored)).toEqual(target);
    } finally {
      await host.dispose();
    }
  }, 60000);

  it("writes a scene target that names only one endpoint, and reads it back", async () => {
    const host = await harness();
    try {
      const target = {
        format: TARGET_FORMAT,
        kind: "scene" as const,
        scene_id: SCENE,
        offset_start_frame: 10,
      };
      const created = await host.service.createFeedback(
        createRequest(host.board, "场景只写了起点。", "nl013-single-scene", target),
        OWNER,
      );
      const feedbackId = created.item.feedback.feedback_id;

      expect(created.item.feedback.target).toEqual(target);
      /* The scene is measured inside the shot the Host binds it to. */
      expect(created.item.feedback.observed_end_frame_exclusive - created.item.feedback.observed_start_frame)
        .toBe(shotDuration(host.board) - 10);

      const stored = JSON.parse(String(host.row(feedbackId)!["target_json"]));
      expect(stored).toEqual(target);

      const read = await host.service.readFeedback({ project_id: PROJECT }, OWNER);
      expect(read.items[0]!.item.feedback.target).toEqual(target);
      expect(readFeedbackAnchorTarget(stored)).toEqual(target);
    } finally {
      await host.dispose();
    }
  }, 60000);

  it("refuses an explicit range that is empty or inverted, and writes nothing", async () => {
    const host = await harness();
    try {
      await expect(host.service.createFeedback(
        createRequest(host.board, "倒过来的区间。", "nl013-single-inverted", {
          format: TARGET_FORMAT,
          kind: "shot" as const,
          shot_id: SHOT,
          offset_start_frame: 30,
          offset_end_frame_exclusive: 20,
        }),
        OWNER,
      )).rejects.toThrow();
      await expect(host.service.createFeedback(
        createRequest(host.board, "空的区间。", "nl013-single-empty", {
          format: TARGET_FORMAT,
          kind: "shot" as const,
          shot_id: SHOT,
          offset_start_frame: 20,
          offset_end_frame_exclusive: 20,
        }),
        OWNER,
      )).rejects.toThrow();
      const read = await host.service.readFeedback({ project_id: PROJECT }, OWNER);
      expect(read.items.length).toBe(0);
    } finally {
      await host.dispose();
    }
  }, 60000);
});
