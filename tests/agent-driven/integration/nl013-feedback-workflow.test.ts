/**
 * NL-013 D-05/D-06 · the chapter feedback workflow on the production service and the
 * production storage.
 *
 * What is REAL here: the `RevisionStore` on a real SQLite file, the frozen CP-A0 schema
 * with the real NL-013 namespace on top of it, the real `ProductSqliteRepository` on
 * the same connection, the real `Nl013FeedbackService` — the class the Host's route
 * handlers call — and the real `chapter-index` projection over the real NL-007 product
 * artifact, reached through the production `ChapterFactsProvider` seam.
 *
 * What is NOT exercised here: the HTTP route end-to-end wiring (the `AgentHttpRouter`
 * and the application dispatcher). The route handlers are thin adapters over this very
 * service, and no case in this file instantiates a Host or calls a route; the receipt
 * of this ticket states that boundary as unverified.
 *
 * What the cases prove:
 *
 * - the namespace is additive: the frozen `cp_a0_*` fingerprint does not move, the
 *   receipt names the ancestors it was written over, and the facts cannot be updated or
 *   deleted;
 * - one feedback fact is written in one transaction with its idempotency receipt, an
 *   exact replay returns the same fact, and an altered body under the same key is
 *   refused with nothing written;
 * - a request that was prepared against another revision is refused with nothing
 *   written — neither the fact nor the idempotency receipt;
 * - the fact is read back with the CURRENT projection of its anchor: the anchor follows
 *   its stable shot id when the preceding shot moves, and a deleted target ends in an
 *   explicit stale — never in a nearest target;
 * - a resolution is appended once, and the original fact is untouched afterwards;
 * - the same fact is there after the Host reopened the database file.
 */

import { describe, it, expect } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { spawn, type ChildProcess } from "node:child_process";
import { fileURLToPath } from "node:url";
import type { DatabaseSync } from "node:sqlite";
import { RevisionStore } from "../../../src/host/projects/revision-store.js";
import { ProductSqliteRepository } from "../../../src/host/agent-driven/product-sqlite-repository.js";
import {
  applyAgentSchema,
  enableResearchTemplateSchema,
  enableResearchTemplateV2Schema,
} from "../../../src/host/agent-driven/agent-schema.js";
import { agentSchemaFingerprint } from "../../../src/host/agent-driven/personal-template-schema.js";
import {
  enableNl013FeedbackSchema,
  verifyNl013FeedbackSchema,
  NL013_FEEDBACK_DDL,
  NL013_FEEDBACK_NAMESPACE,
  NL013_FEEDBACK_RECEIPT_ID,
} from "../../../src/host/agent-driven/nl013-feedback-store.js";
import {
  Nl013FeedbackService,
  type Nl013Principal,
} from "../../../src/host/agent-driven/nl013-feedback-service.js";
import type { ChapterFactsProvider, PreparedChapterFacts } from "../../../src/host/agent-driven/nl013-chapter-facts.js";
import { ProductError } from "../../../src/host/creative/trusted-context.js";
import { preparedSourceConsumerGraph } from "../../../src/host/agent-driven/created-source-publisher.js";
import {
  CHAPTER_FACTS_FORMAT,
  chapterDeclarationsFromResearchFirstChapter,
  type ChapterFactsInput,
} from "../../../src/host/agent-driven/chapter-index.js";
import type { ExplainerScene, Storyboard } from "../../../src/contracts/agent-driven-types.js";
import { NL013_BOARD, NL013_SCRIPT } from "../fixtures/nl013-chapter-board.js";

const PROJECT = "project_nl013feedback01";
const RUN = "run_nl013feedback01";
const OWNER: Nl013Principal = { principal_id: "owner", channel: "trusted_ui" };
const FOREIGN: Nl013Principal = { principal_id: "other", channel: "trusted_ui" };
/**
 * A SECOND admitted principal.
 *
 * The owner guard is a PORT of the composition: the case supplies it, and a case that
 * admits a second principal reaches the service's own receipt-principal and author
 * checks. The production bootstrap owner is unique today, so this proves the SERVICE's
 * binding and not a production path with two owners.
 */
const SECOND: Nl013Principal = { principal_id: "second", channel: "trusted_ui" };
const TARGET_FORMAT = "narralens.feedback-anchor-target@1" as const;
/** The one chapter the research profile declares: the first three paragraphs. */
const CHAPTER_ONE = ["p-nl007-c01", "p-nl007-c02", "p-nl007-c03"];

/** The TSX runner of the lock holder. */
const TSX = fileURLToPath(new URL("../../../node_modules/.bin/tsx", import.meta.url));
/**
 * The SECOND PROCESS that holds the SQLite write lock.
 *
 * It writes no row and touches nothing but the lock: the wait it creates has to be
 * real, and a second connection of the same thread cannot release the lock while the
 * caller's own `BEGIN IMMEDIATE` spins inside SQLite's busy handler.
 */
const HOLDER = fileURLToPath(new URL("../media/narration-lock-holder.ts", import.meta.url));
/** Long enough to be a real wait, short enough to stay inside `busy_timeout=5000`. */
const HOLD_MS = 900;
/** How long the session of a case stays current after the call started. */
const SESSION_GRACE_MS = 250;

interface Shot {
  readonly shot_id: string;
  readonly paragraph_id: string;
  readonly asset_id: string | null;
  readonly concept_text: string;
  duration_frames: number;
}

/** The state of the "committed" board, so a case can move it and read it again. */
interface BoardState {
  snapshot_id: string;
  source_digest: string;
  revision: number;
  shots: Shot[];
}

/**
 * The scenes of the board that still bind a shot of the current board.
 *
 * A scene whose shot is gone is a scene of a revision that no longer exists, so it
 * goes with it.
 */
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

/**
 * The real producer's consumer membership of a board.
 *
 * The producer publishes one clip per shot, a second clip for a shot that carries an
 * editable concept page, and the narration clip. The membership is derived here from
 * the SAME board the facts carry, so the consumer graph and the storyboard cannot
 * disagree about the frame layout.
 */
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
      // The script of a revision and its storyboard agree: a paragraph whose only
      // shot is gone is a paragraph the revision no longer has.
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
      // The declaration names paragraphs of THIS revision: a declared paragraph that
      // the revision no longer has is a broken revision, not a chapter of it.
      CHAPTER_ONE.filter((paragraphId) =>
        shots.some((shot) => shot.paragraph_id === paragraphId),
      ),
    ),
  };
}

interface Harness {
  readonly revisions: RevisionStore;
  readonly repository: ProductSqliteRepository;
  readonly service: Nl013FeedbackService;
  readonly board: BoardState;
  readonly path: string;
  readonly root: string;
  /** The counts, read from the database itself. */
  counts(): { facts: number; resolutions: number; receipts: number };
  /** The count of the RESOLVE receipts, read from the database itself. */
  resolveReceipts(): number;
  /** Moves the committed board and commits it, the way a new snapshot would. */
  commit(next: Partial<BoardState>): void;
  /** The stored fact row, read from the database. */
  row(feedbackId: string): Record<string, unknown> | null;
  /** Closes the database. The files stay. */
  close(): void;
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
interface HarnessOptions {
  /** The private seam of the service, between the preparation and the write. */
  readonly hooks?: { readonly afterPrepare?: () => void };
  /** The clock of the service, so a case can order the facts it writes. */
  readonly now?: () => Date;
  /** The current-session port of the composition. */
  readonly session?: { readonly assertSessionCurrent?: (principal: Nl013Principal) => void };
  /** The namespace extension of the database. The default is the real extension. */
  readonly enableSchema?: (db: DatabaseSync) => void;
  /** The principals the owner guard admits. The default is the owner alone. */
  readonly owners?: readonly string[];
  /** The facts seam of the service, for a case that has to shape the preparation. */
  readonly prepare?: (projectId: string, board: BoardState) => Promise<PreparedChapterFacts>;
}

async function harness(options: HarnessOptions = {}): Promise<Harness> {
  const root = await mkdtemp(join(tmpdir(), "narralens-nl013-"));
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
    (options.enableSchema ?? ((database: DatabaseSync) => enableNl013FeedbackSchema(database)))(db);
  });

  const provider: ChapterFactsProvider = {
    prepare: async (projectId: string): Promise<PreparedChapterFacts> =>
      options.prepare === undefined
        ? { facts: factsOf(projectId, board), release: () => undefined }
        : await options.prepare(projectId, board),
  };

  // The principals the owner guard admits. The default is the owner alone: a case
  // that needs a second admitted principal says so, and the guard itself — the
  // production port — is never weakened.
  const owners = options.owners ?? [OWNER.principal_id];

  const service = new Nl013FeedbackService({
    repository,
    revisions,
    facts: provider,
    // The owner rule of the creative authority: a principal that does not own the
    // project is told nothing about it.
    assertOwner: (projectId: string, principalId: string) => {
      if (!owners.includes(principalId)) throw new ProductError("NOT_FOUND", "No owned committed project");
    },
    ...(options.now === undefined ? {} : { now: options.now }),
    ...(options.session?.assertSessionCurrent === undefined
      ? {}
      : { assertSessionCurrent: options.session.assertSessionCurrent }),
    ...(options.hooks === undefined ? {} : { hooks: options.hooks }),
  });

  const counts = (): { facts: number; resolutions: number; receipts: number } =>
    revisions.compose((db) => {
      const handle = db as { prepare: (sql: string) => { get: (...args: unknown[]) => unknown } };
      const one = (sql: string, ...args: unknown[]): number =>
        Number((handle.prepare(sql).get(...args) as { n: number }).n);
      return {
        facts: one("SELECT count(*) AS n FROM nl013_feedback_fact WHERE project_id=?", PROJECT),
        resolutions: one("SELECT count(*) AS n FROM nl013_feedback_resolution WHERE project_id=?", PROJECT),
        receipts: one(
          "SELECT count(*) AS n FROM operation_idempotency WHERE project_id=? AND operation_kind=?",
          PROJECT,
          "agent.v1:feedback.create",
        ),
      };
    }) as { facts: number; resolutions: number; receipts: number };

  const resolveReceipts = (): number =>
    revisions.compose((db) => {
      const handle = db as { prepare: (sql: string) => { get: (...args: unknown[]) => unknown } };
      return Number(
        (
          handle
            .prepare("SELECT count(*) AS n FROM operation_idempotency WHERE project_id=? AND operation_kind=?")
            .get(PROJECT, "agent.v1:feedback.resolve") as { n: number }
        ).n,
      );
    });

  const commit = (next: Partial<BoardState>): void => {
    Object.assign(board, next);
    revisions.compose((db) => {
      const handle = db as { prepare: (sql: string) => { run: (...args: unknown[]) => unknown } };
      handle
        .prepare(
          `UPDATE active_commit SET revision=?, snapshot_id=?, source_digest=?, transaction_id=?, created_at=?
           WHERE project_id=?`,
        )
        .run(
          board.revision,
          board.snapshot_id,
          board.source_digest,
          `txn_${board.revision}`,
          "2026-12-10T00:00:00.000Z",
          PROJECT,
        );
    });
  };

  const row = (feedbackId: string): Record<string, unknown> | null =>
    revisions.compose((db) => {
      const handle = db as { prepare: (sql: string) => { get: (...args: unknown[]) => unknown } };
      const found = handle
        .prepare("SELECT * FROM nl013_feedback_fact WHERE project_id=? AND feedback_id=?")
        .get(PROJECT, feedbackId);
      return (found ?? null) as Record<string, unknown> | null;
    }) as Record<string, unknown> | null;

  return {
    revisions,
    repository,
    service,
    board,
    path,
    root,
    counts,
    resolveReceipts,
    commit,
    row,
    close: () => revisions.close(),
    dispose: async () => {
      // A case may close the store itself before it reopens the file; the disposal
      // must not fail on a store that is already closed.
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
function createRequest(board: BoardState, body: string, key: string) {
  return {
    meta: { idempotency_key: key, correlation_id: key },
    project_id: PROJECT,
    run_id: RUN,
    snapshot_id: board.snapshot_id,
    source_digest: board.source_digest,
    revision: board.revision,
    target: { format: TARGET_FORMAT, kind: "shot" as const, shot_id: "shot-nl007-c02" },
    body,
  };
}

/**
 * The session of the composition, revocable while a request is in flight.
 *
 * It is the Host's own current-session port: the same shape the Host wires, so a case
 * can revoke the session in the window between the preparation and the write, and
 * renew it afterwards to prove that a FRESH live session still succeeds.
 */
function revocableSession(): {
  assertSessionCurrent: (principal: Nl013Principal) => void;
  revoke: () => void;
  renew: () => void;
} {
  let revoked = false;
  return {
    assertSessionCurrent: () => {
      if (revoked) throw new ProductError("UNAUTHORIZED", "The session that asked for this has ended");
    },
    revoke: () => {
      revoked = true;
    },
    renew: () => {
      revoked = false;
    },
  };
}

/** The error code of a refused call, or the name of the absence of one. */
async function codeOf(run: () => Promise<unknown>): Promise<string> {
  try {
    await run();
    return "NO_ERROR";
  } catch (error) {
    return (error as { code?: unknown }).code === undefined ? "NO_CODE" : String((error as { code: unknown }).code);
  }
}

/** The code AND the message of a refused call. Two refusals that are equal disclose the same. */
async function refusalOf(run: () => Promise<unknown>): Promise<{ code: string; message: string }> {
  try {
    await run();
  } catch (error) {
    const failure = error as { code?: unknown; message?: unknown };
    return {
      code: failure.code === undefined ? "NO_CODE" : String(failure.code),
      message: failure.message === undefined ? "NO_MESSAGE" : String(failure.message),
    };
  }
  return { code: "NO_ERROR", message: "NO_ERROR" };
}

/** One macrotask: enough for a pending promise chain to reach its next await. */
const tick = (): Promise<void> => new Promise<void>((resolve) => { setTimeout(resolve, 0); });

/**
 * Holds the SQLite write lock in ANOTHER PROCESS and resolves once it really owns it.
 *
 * The wait it creates is real: the caller's own `BEGIN IMMEDIATE` spins inside
 * SQLite's busy handler until this process lets the lock go.
 */
async function holdWriteLock(databasePath: string, ms: number): Promise<ChildProcess> {
  const child = spawn(TSX, [HOLDER, databasePath, String(ms)], { stdio: ["ignore", "pipe", "pipe"] });
  await new Promise<void>((done, fail) => {
    let seen = "";
    child.stdout?.on("data", (chunk: Buffer) => {
      seen += chunk.toString("utf8");
      if (seen.includes("held")) done();
    });
    child.on("error", fail);
    child.on("exit", (code) => {
      if (!seen.includes("held")) fail(new Error(`the lock holder exited early with ${String(code)}`));
    });
  });
  return child;
}

/** Waits for the lock holder to leave, so the database is free again. */
async function awaitHolder(child: ChildProcess): Promise<void> {
  if (child.exitCode !== null || child.signalCode !== null) return;
  await new Promise<void>((done) => { child.once("exit", () => done()); });
}

/** Ends a lock holder that is still alive, so it never outlives its database. */
function killHolder(child: ChildProcess | null): void {
  if (child === null) return;
  try {
    child.kill("SIGKILL");
  } catch {
    /* already gone */
  }
}

/**
 * The session of the composition, whose authority is a DEADLINE.
 *
 * It is the Host's own current-session port in the shape the Host wires: the port
 * proves the session that arrived is still the current one. The deadline is the
 * authority that ends — the same shape as a revoked session, and it can end while
 * the caller waits for a lock the caller cannot see.
 */
function deadlineSession(): {
  assertSessionCurrent: (principal: Nl013Principal) => void;
  endsAt: (deadline: number) => void;
} {
  let deadline = Number.POSITIVE_INFINITY;
  return {
    assertSessionCurrent: () => {
      if (Date.now() >= deadline) {
        throw new ProductError("UNAUTHORIZED", "The session that asked for this has ended");
      }
    },
    endsAt: (value: number) => {
      deadline = value;
    },
  };
}

describe("NL-013 D-05/D-06 · the feedback workflow on the production service and storage", () => {
  it("adds the namespace without moving the frozen fingerprint and keeps the facts immutable", async () => {
    const host = await harness();
    try {
      const fingerprints = host.revisions.compose((db) => {
        const handle = db as { prepare: (sql: string) => { get: () => unknown } };
        return {
          frozen: agentSchemaFingerprint(db),
          receipt: handle.prepare("SELECT * FROM nl013_feedback_schema_receipt").get(),
        };
      }) as { frozen: string; receipt: Record<string, unknown> };
      // The frozen namespace did not move: the receipt says so twice.
      expect(String(fingerprints.receipt["from_fingerprint"])).toBe(fingerprints.frozen);
      expect(String(fingerprints.receipt["to_fingerprint"])).toBe(fingerprints.frozen);
      expect(JSON.parse(String(fingerprints.receipt["ancestor_chain"]))).toEqual([]);
      expect(host.revisions.compose((db) => verifyNl013FeedbackSchema(db))).toBe(true);

      /* One fact is written, and it cannot be updated or deleted afterwards. */
      const created = await host.service.createFeedback(
        createRequest(host.board, "这一段的第二个镜头太长了。", "nl013-create-immutable"),
        OWNER,
      );
      const feedbackId = created.item.feedback.feedback_id;
      expect(host.counts().facts).toBe(1);

      expect(() =>
        host.revisions.compose((db) => {
          const handle = db as { prepare: (sql: string) => { run: (...args: unknown[]) => unknown } };
          handle.prepare("UPDATE nl013_feedback_fact SET body=? WHERE project_id=? AND feedback_id=?").run(
            "改了正文。",
            PROJECT,
            feedbackId,
          );
        }),
      ).toThrow();
      expect(() =>
        host.revisions.compose((db) => {
          const handle = db as { prepare: (sql: string) => { run: (...args: unknown[]) => unknown } };
          handle.prepare("DELETE FROM nl013_feedback_fact WHERE project_id=? AND feedback_id=?").run(
            PROJECT,
            feedbackId,
          );
        }),
      ).toThrow();
      expect(host.counts().facts).toBe(1);
      expect(String(host.row(feedbackId)!["body"])).toBe("这一段的第二个镜头太长了。");
    } finally {
      await host.dispose();
    }
  }, 60000);

  it("writes the fact and its receipt in one transaction, replays exactly and refuses an altered body", async () => {
    const host = await harness();
    try {
      const request = createRequest(host.board, "这一段的开场画面与后一句对不上。", "nl013-create-replay");
      const created = await host.service.createFeedback(request, OWNER);
      const feedbackId = created.item.feedback.feedback_id;
      expect(host.counts()).toEqual({ facts: 1, resolutions: 0, receipts: 1 });

      /* The row and the answer agree on every identity the contract names. */
      const row = host.row(feedbackId)!;
      expect(String(row["project_id"])).toBe(PROJECT);
      expect(String(row["run_id"])).toBe(RUN);
      expect(String(row["snapshot_id"])).toBe(host.board.snapshot_id);
      expect(String(row["source_digest"])).toBe(host.board.source_digest);
      expect(Number(row["revision"])).toBe(host.board.revision);
      expect(String(row["body"])).toBe(request.body);
      expect(JSON.parse(String(row["target_json"]))).toEqual(request.target);
      expect(Number(row["observed_start_frame"])).toBe(created.item.feedback.observed_start_frame);
      expect(Number(row["observed_end_frame_exclusive"])).toBe(created.item.feedback.observed_end_frame_exclusive);

      /* The exact replay: the same key and the same body return the same fact. */
      const replay = await host.service.createFeedback(request, OWNER);
      expect(replay.item.feedback.feedback_id).toBe(feedbackId);
      expect(replay.item.feedback.created_at).toBe(created.item.feedback.created_at);
      expect(host.counts()).toEqual({ facts: 1, resolutions: 0, receipts: 1 });

      /* The altered body under the same key: refused, and nothing was written. */
      await expect(
        host.service.createFeedback({ ...request, body: "换一个内容重发。" }, OWNER),
      ).rejects.toThrow();
      expect(host.counts()).toEqual({ facts: 1, resolutions: 0, receipts: 1 });
      expect(String(host.row(feedbackId)!["body"])).toBe(request.body);
    } finally {
      await host.dispose();
    }
  }, 60000);

  it("refuses a request that was prepared against another revision and writes nothing", async () => {
    // The window the production seam exposes: the facts are prepared, and the
    // transaction has not been taken yet.
    const host = await harness({
      hooks: {
        afterPrepare: () => {
          // A new snapshot is committed between the preparation and the write.
          host!.commit({ revision: 2, source_digest: "f".repeat(64) });
        },
      },
    });
    try {
      const request = createRequest(host.board, "这一条会撞上竞态。", "nl013-create-race");
      await expect(host.service.createFeedback(request, OWNER)).rejects.toThrow(/moved on|revision/i);
      // Neither the fact nor the idempotency receipt was written.
      expect(host.counts()).toEqual({ facts: 0, resolutions: 0, receipts: 0 });
    } finally {
      await host.dispose();
    }
  }, 60000);

  it("reads the fact back, follows the anchor when the preceding shot moves and reports a deleted target as stale", async () => {
    const host = await harness();
    try {
      const created = await host.service.createFeedback(
        createRequest(host.board, "锚在这个镜头上。", "nl013-create-anchor"),
        OWNER,
      );
      const feedbackId = created.item.feedback.feedback_id;
      const before = created.item.feedback;

      /* The read: the original fact and the CURRENT projection of its anchor. */
      const read = await host.service.readFeedback({ project_id: PROJECT }, OWNER);
      expect(read.items.length).toBe(1);
      const entry = read.items[0]!;
      expect(entry.item.feedback.feedback_id).toBe(feedbackId);
      expect(entry.item.feedback.body).toBe(before.body);
      expect(entry.item.resolution).toBeNull();
      expect(entry.current_projection.anchor_resolution.state).toBe("resolved");
      if (entry.current_projection.anchor_resolution.state !== "resolved") throw new Error("not resolved");
      expect(entry.current_projection.anchor_resolution.shot_ids).toEqual(["shot-nl007-c02"]);

      /* The preceding shot grows: the anchor follows its own stable shot id, and the
       * segments are the NEW exact range — not the old one and not a neighbour. */
      host.commit({
        revision: 2,
        source_digest: "e".repeat(64),
        shots: host.board.shots.map((shot) =>
          shot.shot_id === "shot-nl007-c01" ? { ...shot, duration_frames: shot.duration_frames + 120 } : shot,
        ),
      });
      const moved = await host.service.readFeedback({ project_id: PROJECT }, OWNER);
      const movedEntry = moved.items[0]!;
      expect(movedEntry.item.feedback.observed_start_frame).toBe(before.observed_start_frame);
      expect(movedEntry.item.feedback.body).toBe(before.body);
      expect(movedEntry.current_projection.anchor_resolution.state).toBe("resolved");
      if (movedEntry.current_projection.anchor_resolution.state !== "resolved") throw new Error("not resolved");
      const resolution = movedEntry.current_projection.anchor_resolution;
      expect(resolution.shot_ids).toEqual(["shot-nl007-c02"]);
      expect(resolution.start_frame).toBe(before.observed_start_frame + 120);
      expect(resolution.end_frame_exclusive).toBe(before.observed_end_frame_exclusive + 120);
      expect(resolution.same_source_digest).toBe(false);
      expect(resolution.envelope_relocated).toBe(true);
      expect(resolution.segments.length).toBe(1);
      expect(resolution.segments[0]!.start_frame).toBe(resolution.start_frame);
      expect(resolution.segments[0]!.end_frame_exclusive).toBe(resolution.end_frame_exclusive);
      expect(resolution.segments[0]!.shot_ids).toEqual(["shot-nl007-c02"]);

      /* The target is deleted: the fact stays, and the anchor is stale with a reason. */
      host.commit({
        revision: 3,
        source_digest: "d".repeat(64),
        shots: host.board.shots.filter((shot) => shot.shot_id !== "shot-nl007-c02"),
      });
      const stale = await host.service.readFeedback({ project_id: PROJECT }, OWNER);
      const staleEntry = stale.items[0]!;
      expect(staleEntry.item.feedback.feedback_id).toBe(feedbackId);
      expect(staleEntry.item.feedback.body).toBe(before.body);
      expect(staleEntry.current_projection.anchor_resolution.state).toBe("stale");
      if (staleEntry.current_projection.anchor_resolution.state !== "stale") throw new Error("not stale");
      expect(staleEntry.current_projection.anchor_resolution.reason).toBe("not_found");
    } finally {
      await host.dispose();
    }
  }, 60000);

  it("appends exactly one resolution, keeps the original fact and refuses a principal that does not own the project", async () => {
    const host = await harness();
    try {
      const created = await host.service.createFeedback(
        createRequest(host.board, "请把这一段改一下。", "nl013-create-resolve"),
        OWNER,
      );
      const feedbackId = created.item.feedback.feedback_id;

      /* A principal that does not own the project is told nothing. */
      await expect(host.service.readFeedback({ project_id: PROJECT }, FOREIGN)).rejects.toThrow();
      await expect(
        host.service.createFeedback(createRequest(host.board, "别人的工程。", "nl013-create-foreign"), FOREIGN),
      ).rejects.toThrow();
      expect(host.counts()).toEqual({ facts: 1, resolutions: 0, receipts: 1 });

      /* The resolution: one appended fact, and the original fact is untouched. */
      const resolved = await host.service.resolveFeedback(
        {
          meta: { idempotency_key: "nl013-resolve-1", correlation_id: "nl013-resolve-1" },
          project_id: PROJECT,
          feedback_id: feedbackId,
          resolution_note: "已经改了这一段。",
        },
        OWNER,
      );
      expect(resolved.item.resolution).not.toBeNull();
      expect(resolved.item.resolution!.feedback_id).toBe(feedbackId);
      expect(resolved.item.feedback.body).toBe(created.item.feedback.body);
      expect(host.counts()).toEqual({ facts: 1, resolutions: 1, receipts: 1 });
      expect(String(host.row(feedbackId)!["body"])).toBe(created.item.feedback.body);

      /* The read shows the resolved state, and it is derived from the resolution fact. */
      const read = await host.service.readFeedback({ project_id: PROJECT }, OWNER);
      expect(read.items[0]!.item.resolution).not.toBeNull();
      expect(read.items[0]!.item.resolution!.note).toBe("已经改了这一段。");

      /* The second resolution of the same fact: refused, and nothing was written. */
      await expect(
        host.service.resolveFeedback(
          {
            meta: { idempotency_key: "nl013-resolve-2", correlation_id: "nl013-resolve-2" },
            project_id: PROJECT,
            feedback_id: feedbackId,
            resolution_note: "再确认一次。",
          },
          OWNER,
        ),
      ).rejects.toThrow();
      expect(host.counts()).toEqual({ facts: 1, resolutions: 1, receipts: 1 });
    } finally {
      await host.dispose();
    }
  }, 60000);

  it("reads the same fact after the Host reopened the database", async () => {
    const host = await harness();
    const feedbackId = (
      await host.service.createFeedback(
        createRequest(host.board, "重开之后这条意见还在。", "nl013-create-reopen"),
        OWNER,
      )
    ).item.feedback.feedback_id;
    host.close();

    /* A second Host opens the same database file: the fact is there, unchanged. */
    const reopened = new RevisionStore(host.path);
    try {
      const repository = new ProductSqliteRepository(reopened);
      const service = new Nl013FeedbackService({
        repository,
        revisions: reopened,
        facts: {
          prepare: async (projectId: string): Promise<PreparedChapterFacts> => ({
            facts: factsOf(projectId, host.board),
            release: () => undefined,
          }),
        },
        assertOwner: () => undefined,
      });
      const read = await service.readFeedback({ project_id: PROJECT }, OWNER);
      expect(read.items.length).toBe(1);
      expect(read.items[0]!.item.feedback.feedback_id).toBe(feedbackId);
      expect(read.items[0]!.item.feedback.body).toBe("重开之后这条意见还在。");
      expect(read.items[0]!.current_projection.anchor_resolution.state).toBe("resolved");
    } finally {
      reopened.close();
      await rm(host.root, { recursive: true, force: true });
    }
  }, 60000);

  it("answers an exact replay with the original response after the project moved on", async () => {
    const host = await harness();
    try {
      const request = createRequest(host.board, "重放要回到原来那一条。", "nl013-create-replay-moved");
      const created = await host.service.createFeedback(request, OWNER);
      const feedbackId = created.item.feedback.feedback_id;

      /* The project moves on: a new snapshot is committed. */
      host.commit({ revision: 2, source_digest: "b".repeat(64) });

      /* The exact replay: the same key and the same body return THAT answer — the
       * receipt is looked up before the current snapshot is resolved again, so a
       * project that moved on does not turn the replay into a revision conflict. */
      const replay = await host.service.createFeedback(request, OWNER);
      expect(replay.item.feedback.feedback_id).toBe(feedbackId);
      expect(replay.item.feedback.created_at).toBe(created.item.feedback.created_at);
      expect(replay.item.feedback.revision).toBe(created.item.feedback.revision);
      expect(host.counts()).toEqual({ facts: 1, resolutions: 0, receipts: 1 });

      /* The same key with another body: an idempotency conflict — and not the
       * revision conflict the older order would have produced. */
      expect(
        await codeOf(() => host.service.createFeedback({ ...request, body: "换一个内容重发。" }, OWNER)),
      ).toBe("IDEMPOTENCY_CONFLICT");
      expect(host.counts()).toEqual({ facts: 1, resolutions: 0, receipts: 1 });
      expect(String(host.row(feedbackId)!["body"])).toBe(request.body);
    } finally {
      await host.dispose();
    }
  }, 60000);

  it("pages the feedback with an exclusive cursor: every fact exactly once", async () => {
    // A clock that moves, so the facts have a stable and distinct order.
    let tick = 0;
    const host = await harness({ now: () => new Date(Date.UTC(2026, 11, 10, 0, 0, 0) + (tick++) * 1000) });
    try {
      const ids: string[] = [];
      for (const body of ["第一条意见。", "第二条意见。", "第三条意见。"]) {
        const created = await host.service.createFeedback(
          createRequest(host.board, body, `nl013-page-${ids.length}`),
          OWNER,
        );
        ids.push(created.item.feedback.feedback_id);
      }

      /* Page by page, with the cursor the previous page answered. */
      const walked: string[] = [];
      let cursor: string | null = null;
      for (let page = 0; page < 5; page++) {
        const read = await host.service.readFeedback(
          { project_id: PROJECT, limit: 1, ...(cursor === null ? {} : { after_feedback_id: cursor }) },
          OWNER,
        );
        expect(read.items.length).toBeLessThanOrEqual(1);
        for (const entry of read.items) walked.push(entry.item.feedback.feedback_id);
        if (read.next_after_feedback_id === null) break;
        /* The cursor is the LAST fact of the page that was answered, and the next page
         * starts after it: the fact the cursor names is not repeated. */
        expect(read.next_after_feedback_id).toBe(read.items[read.items.length - 1]!.item.feedback.feedback_id);
        cursor = read.next_after_feedback_id;
      }

      /* No duplicate, no gap: the walk covers every fact exactly once, in order. */
      expect(walked).toEqual(ids);
      expect(new Set(walked).size).toBe(ids.length);

      /* The last page answers no cursor: there is nothing after it. */
      const last = await host.service.readFeedback(
        { project_id: PROJECT, limit: 1, after_feedback_id: ids[ids.length - 1]! },
        OWNER,
      );
      expect(last.items.length).toBe(0);
      expect(last.next_after_feedback_id).toBeNull();
    } finally {
      await host.dispose();
    }
  }, 60000);

  it("writes neither a fact nor a receipt when the session is revoked before the write", async () => {
    const session = revocableSession();
    let armed = false;
    const host = await harness({
      session,
      hooks: {
        afterPrepare: () => {
          // The session is revoked in the window between the preparation of the facts
          // and the transaction that writes them.
          if (armed) session.revoke();
        },
      },
    });
    try {
      const first = createRequest(host.board, "第一条会话正常的意见。", "nl013-session-1");
      const created = await host.service.createFeedback(first, OWNER);
      expect(host.counts()).toEqual({ facts: 1, resolutions: 0, receipts: 1 });

      /* A second request whose session is revoked in the prepare window: neither the
       * fact nor the idempotency receipt is written. */
      armed = true;
      const second = createRequest(host.board, "会话在准备之后被撤销。", "nl013-session-2");
      expect(await codeOf(() => host.service.createFeedback(second, OWNER))).toBe("UNAUTHORIZED");
      expect(host.counts()).toEqual({ facts: 1, resolutions: 0, receipts: 1 });

      /* The replay of an answered request is refused as well: the session is proved
       * before the receipt is looked up, so a revoked session learns nothing. */
      expect(await codeOf(() => host.service.createFeedback(first, OWNER))).toBe("UNAUTHORIZED");
      expect(host.counts()).toEqual({ facts: 1, resolutions: 0, receipts: 1 });
      expect(String(host.row(created.item.feedback.feedback_id)!["body"])).toBe(first.body);
    } finally {
      await host.dispose();
    }
  }, 60000);

  it("refuses a forged extension receipt and leaves the existing database exactly as it was", async () => {
    // A database that carries the namespace and a receipt whose fingerprint is NOT the
    // one of the ancestor state it names. Everything else about the receipt is right:
    // the DDL hash, the chain and the digest of the real ancestor receipts.
    const host = await harness({
      enableSchema: (db: DatabaseSync) => {
        db.exec(NL013_FEEDBACK_DDL);
        const base = db.prepare("SELECT * FROM agent_driven_schema_receipt").all();
        const digest = createHash("sha256").update(JSON.stringify({ base })).digest("hex");
        db.prepare("INSERT INTO nl013_feedback_schema_receipt VALUES(?,?,?,?,?,?,?,?)").run(
          NL013_FEEDBACK_RECEIPT_ID,
          NL013_FEEDBACK_NAMESPACE,
          createHash("sha256").update(NL013_FEEDBACK_DDL).digest("hex"),
          "f".repeat(64),
          "f".repeat(64),
          "[]",
          digest,
          "2026-12-10T00:00:00.000Z",
        );
      },
    });
    try {
      /* The forged receipt does not verify. */
      expect(host.revisions.compose((db) => verifyNl013FeedbackSchema(db))).toBe(false);
      /* The extension refuses to repair a state it cannot prove. */
      expect(() => host.revisions.compose((db) => enableNl013FeedbackSchema(db))).toThrow();
      expect(host.revisions.compose((db) => verifyNl013FeedbackSchema(db))).toBe(false);

      /* The existing library is intact: the frozen namespace did not move and the
       * project facts are still there. */
      const state = host.revisions.compose((db) => {
        const handle = db as { prepare: (sql: string) => { get: (...args: unknown[]) => unknown } };
        return {
          frozen: agentSchemaFingerprint(db),
          projects: Number((handle.prepare("SELECT count(*) AS n FROM project_state").get() as { n: number }).n),
          runs: Number((handle.prepare("SELECT count(*) AS n FROM cp_a0_run").get() as { n: number }).n),
        };
      }) as { frozen: string; projects: number; runs: number };
      expect(state.projects).toBe(1);
      expect(state.runs).toBe(1);
      const receipt = host.revisions.compose((db) =>
        db.prepare("SELECT schema_fingerprint FROM agent_driven_schema_receipt").get(),
      ) as { schema_fingerprint: string };
      expect(state.frozen).toBe(receipt.schema_fingerprint);

      /* The database still opens after the refusal. */
      host.close();
      const reopened = new RevisionStore(host.path);
      try {
        const rows = reopened.compose((db) => {
          const handle = db as { prepare: (sql: string) => { get: (...args: unknown[]) => unknown } };
          return {
            projects: Number((handle.prepare("SELECT count(*) AS n FROM project_state").get() as { n: number }).n),
            runs: Number((handle.prepare("SELECT count(*) AS n FROM cp_a0_run").get() as { n: number }).n),
          };
        }) as { projects: number; runs: number };
        expect(rows.projects).toBe(1);
        expect(rows.runs).toBe(1);
      } finally {
        reopened.close();
      }
    } finally {
      await host.dispose();
    }
  }, 60000);

  it("rolls the namespace back when the extension fails before the commit", async () => {
    // The namespace is NOT extended by the harness: the extension itself is the thing
    // that fails, between the namespace and the commit.
    const host = await harness({ enableSchema: () => undefined });
    try {
      expect(() =>
        host.revisions.compose((db) =>
          enableNl013FeedbackSchema(db, () => new Date(), {
            afterNamespace: () => {
              throw new Error("the extension failed before the commit");
            },
          }),
        ),
      ).toThrow();

      /* The transaction was rolled back: there is no half-extended database. */
      const after = host.revisions.compose((db) => {
        const handle = db as { prepare: (sql: string) => { get: (...args: unknown[]) => unknown } };
        return {
          namespace: Number(
            (handle.prepare("SELECT count(*) AS n FROM sqlite_schema WHERE name GLOB 'nl013_feedback*'").get() as {
              n: number;
            }).n,
          ),
          projects: Number((handle.prepare("SELECT count(*) AS n FROM project_state").get() as { n: number }).n),
          runs: Number((handle.prepare("SELECT count(*) AS n FROM cp_a0_run").get() as { n: number }).n),
        };
      }) as { namespace: number; projects: number; runs: number };
      expect(after.namespace).toBe(0);
      expect(after.projects).toBe(1);
      expect(after.runs).toBe(1);

      /* The frozen namespace did not move, and the extension can be applied again. */
      const receipt = host.revisions.compose((db) =>
        db.prepare("SELECT schema_fingerprint FROM agent_driven_schema_receipt").get(),
      ) as { schema_fingerprint: string };
      expect(host.revisions.compose((db) => agentSchemaFingerprint(db))).toBe(receipt.schema_fingerprint);
      host.revisions.compose((db) => enableNl013FeedbackSchema(db));
      expect(host.revisions.compose((db) => verifyNl013FeedbackSchema(db))).toBe(true);
    } finally {
      await host.dispose();
    }
  }, 60000);

  /* ------------------------------------------------------------------------------------ */
  /* MAJOR 4 · the session at the lock boundary, and the principal of a receipt and a fact */
  /* ------------------------------------------------------------------------------------ */

  it("refuses a same-key duplicate whose session ended while it waited for the write lock, and leaves one fact and one receipt", async () => {
    // The session of the composition, revocable while a request is in flight.
    const session = revocableSession();
    // The second caller parks at the END of its preparation, on the last await
    // before its transaction: it holds no lock, it has not entered its
    // transaction, and the case decides when it goes on. (The production service
    // has no asynchronous seam AFTER the preparation — its private `afterPrepare`
    // seam is synchronous and cannot park one caller while another one commits.)
    let parkNext = false;
    let releaseParked: (() => void) | null = null;
    const parked = new Promise<void>((resolve) => { releaseParked = resolve; });
    const host = await harness({
      session,
      prepare: async (projectId: string, board: BoardState): Promise<PreparedChapterFacts> => {
        const facts = factsOf(projectId, board);
        if (parkNext) {
          parkNext = false;
          await parked;
        }
        return { facts, release: () => undefined };
      },
    });
    let holder: ChildProcess | null = null;
    try {
      const request = createRequest(host.board, "同一条意见的重复提交。", "nl013-lock-race");

      /* The second caller starts FIRST and parks at the end of its preparation: its
       * initial receipt lookup found nothing, because nothing was written yet. */
      parkNext = true;
      const second = host.service.createFeedback(request, OWNER);
      await tick();
      expect(host.counts()).toEqual({ facts: 0, resolutions: 0, receipts: 0 });

      /* The first caller commits WHILE the second one is parked: one fact, one
       * receipt — the receipt the parked caller will find when it goes on. */
      const first = await host.service.createFeedback(request, OWNER);
      expect(host.counts()).toEqual({ facts: 1, resolutions: 0, receipts: 1 });

      /* The write lock is owned by ANOTHER PROCESS, and the session of the parked
       * caller ends before it acquires its own transaction. */
      holder = await holdWriteLock(host.path, HOLD_MS);
      session.revoke();
      releaseParked!();

      /* The parked caller is refused: it learns NO stored answer and writes nothing. */
      expect(await codeOf(() => second)).toBe("UNAUTHORIZED");
      expect(host.counts()).toEqual({ facts: 1, resolutions: 0, receipts: 1 });
      expect(host.resolveReceipts()).toBe(0);
      expect(String(host.row(first.item.feedback.feedback_id)!["body"])).toBe(request.body);

      /* The one that committed is still the only answer there is: a FRESH live
       * session gets it, and it is the very same stored response. */
      await awaitHolder(holder);
      holder = null;
      session.renew();
      const replay = await host.service.createFeedback(request, OWNER);
      expect(replay.item.feedback.feedback_id).toBe(first.item.feedback.feedback_id);
      expect(host.counts()).toEqual({ facts: 1, resolutions: 0, receipts: 1 });
    } finally {
      killHolder(holder);
      await host.dispose();
    }
  }, 60000);

  it("refuses a create replay whose session ended while it waited for the write lock, and returns no stored answer", async () => {
    // The authority of the session is a deadline: it is current when the call starts
    // and it ends long before the lock is released.
    const session = deadlineSession();
    const host = await harness({ session });
    let holder: ChildProcess | null = null;
    try {
      const request = createRequest(host.board, "同一条意见的重放。", "nl013-lock-replay");
      const created = await host.service.createFeedback(request, OWNER);
      expect(host.counts()).toEqual({ facts: 1, resolutions: 0, receipts: 1 });

      /* A SECOND PROCESS owns the SQLite write lock, and the session of the replay
       * ends while the replay waits for it. */
      holder = await holdWriteLock(host.path, HOLD_MS);
      session.endsAt(Date.now() + SESSION_GRACE_MS);

      /* The replay is refused at the lock boundary, and it returns NO stored answer. */
      expect(await codeOf(() => host.service.createFeedback(request, OWNER))).toBe("UNAUTHORIZED");
      expect(host.counts()).toEqual({ facts: 1, resolutions: 0, receipts: 1 });
      expect(String(host.row(created.item.feedback.feedback_id)!["body"])).toBe(request.body);

      /* A FRESH live session gets the stored answer: the refusal was the session,
       * never the key and never the request. */
      await awaitHolder(holder);
      holder = null;
      session.endsAt(Number.POSITIVE_INFINITY);
      const replay = await host.service.createFeedback(request, OWNER);
      expect(replay.item.feedback.feedback_id).toBe(created.item.feedback.feedback_id);
      expect(replay.item.feedback.created_at).toBe(created.item.feedback.created_at);
      expect(host.counts()).toEqual({ facts: 1, resolutions: 0, receipts: 1 });
    } finally {
      killHolder(holder);
      await host.dispose();
    }
  }, 60000);

  it("refuses a resolve replay whose session ended while it waited for the write lock, and returns no stored answer", async () => {
    const session = deadlineSession();
    const host = await harness({ session });
    let holder: ChildProcess | null = null;
    try {
      const request = createRequest(host.board, "这一条会被解决。", "nl013-lock-resolve-create");
      const created = await host.service.createFeedback(request, OWNER);
      const feedbackId = created.item.feedback.feedback_id;
      const resolve = {
        meta: { idempotency_key: "nl013-lock-resolve", correlation_id: "nl013-lock-resolve" },
        project_id: PROJECT,
        feedback_id: feedbackId,
        resolution_note: "已经改了这一段。",
      };
      const resolved = await host.service.resolveFeedback(resolve, OWNER);
      expect(resolved.item.resolution).not.toBeNull();
      expect(host.counts()).toEqual({ facts: 1, resolutions: 1, receipts: 1 });
      expect(host.resolveReceipts()).toBe(1);

      /* The write lock is owned by ANOTHER PROCESS, and the session of the replay
       * ends while the replay waits for it. */
      holder = await holdWriteLock(host.path, HOLD_MS);
      session.endsAt(Date.now() + SESSION_GRACE_MS);

      /* The resolve replay is refused at the lock boundary, and it returns NO stored
       * answer and writes nothing. */
      expect(await codeOf(() => host.service.resolveFeedback(resolve, OWNER))).toBe("UNAUTHORIZED");
      expect(host.counts()).toEqual({ facts: 1, resolutions: 1, receipts: 1 });
      expect(host.resolveReceipts()).toBe(1);

      /* A FRESH live session gets the stored answer of the author. */
      await awaitHolder(holder);
      holder = null;
      session.endsAt(Number.POSITIVE_INFINITY);
      const replay = await host.service.resolveFeedback(resolve, OWNER);
      expect(replay.item.resolution!.resolution_id).toBe(resolved.item.resolution!.resolution_id);
      expect(host.counts()).toEqual({ facts: 1, resolutions: 1, receipts: 1 });
      expect(host.resolveReceipts()).toBe(1);
    } finally {
      killHolder(holder);
      await host.dispose();
    }
  }, 60000);

  it("refuses to replay the receipt of another principal, and changes no row", async () => {
    // The owner guard admits a second principal: the case reaches the service's own
    // receipt-principal binding through the injected port.
    const host = await harness({ owners: [OWNER.principal_id, SECOND.principal_id] });
    try {
      const request = createRequest(host.board, "第一条意见。", "nl013-principal-replay");
      const created = await host.service.createFeedback(request, OWNER);
      expect(host.counts()).toEqual({ facts: 1, resolutions: 0, receipts: 1 });

      /* The SAME digest and the SAME key, under another admitted principal: no stored
       * answer is returned, and no row changes. */
      expect(await codeOf(() => host.service.createFeedback(request, SECOND))).toBe("UNAUTHORIZED");
      expect(host.counts()).toEqual({ facts: 1, resolutions: 0, receipts: 1 });
      const row = host.row(created.item.feedback.feedback_id)!;
      expect(String(row["created_by"])).toBe(OWNER.principal_id);
      expect(String(row["body"])).toBe(request.body);

      /* The author still gets the stored answer, and a changed body still conflicts. */
      const replay = await host.service.createFeedback(request, OWNER);
      expect(replay.item.feedback.feedback_id).toBe(created.item.feedback.feedback_id);
      expect(replay.item.feedback.created_at).toBe(created.item.feedback.created_at);
      expect(
        await codeOf(() => host.service.createFeedback({ ...request, body: "换一个内容重发。" }, OWNER)),
      ).toBe("IDEMPOTENCY_CONFLICT");
      expect(host.counts()).toEqual({ facts: 1, resolutions: 0, receipts: 1 });
    } finally {
      await host.dispose();
    }
  }, 60000);

  it("refuses to resolve the feedback of another principal, and writes neither a resolution nor a receipt", async () => {
    const host = await harness({ owners: [OWNER.principal_id, SECOND.principal_id] });
    try {
      const request = createRequest(host.board, "请把这一段改一下。", "nl013-author-resolve");
      const created = await host.service.createFeedback(request, OWNER);
      const feedbackId = created.item.feedback.feedback_id;
      const resolve = {
        meta: { idempotency_key: "nl013-author-resolve-key", correlation_id: "nl013-author-resolve-key" },
        project_id: PROJECT,
        feedback_id: feedbackId,
        resolution_note: "别的人来解决。",
      };

      /* Another admitted principal cannot resolve it, and it learns nothing: the
       * refusal is the refusal of a feedback that is not there. */
      const foreign = await refusalOf(() => host.service.resolveFeedback(resolve, SECOND));
      expect(foreign.code).toBe("NOT_FOUND");
      const missing = await refusalOf(() =>
        host.service.resolveFeedback({ ...resolve, feedback_id: "feedback-not-here" }, SECOND),
      );
      expect(missing).toEqual(foreign);

      /* Nothing was written: no resolution, no receipt, and the fact is unchanged. */
      expect(host.counts()).toEqual({ facts: 1, resolutions: 0, receipts: 1 });
      expect(host.resolveReceipts()).toBe(0);
      expect(String(host.row(feedbackId)!["body"])).toBe(request.body);
      expect(String(host.row(feedbackId)!["created_by"])).toBe(OWNER.principal_id);

      /* The AUTHOR resolves it once, and the exact replay answers with that answer. */
      const resolved = await host.service.resolveFeedback(resolve, OWNER);
      expect(resolved.item.resolution).not.toBeNull();
      expect(resolved.item.resolution!.resolved_by).toBe(OWNER.principal_id);
      expect(host.counts()).toEqual({ facts: 1, resolutions: 1, receipts: 1 });
      expect(host.resolveReceipts()).toBe(1);
      const replay = await host.service.resolveFeedback(resolve, OWNER);
      expect(replay.item.resolution!.resolution_id).toBe(resolved.item.resolution!.resolution_id);
      expect(host.counts()).toEqual({ facts: 1, resolutions: 1, receipts: 1 });
      expect(host.resolveReceipts()).toBe(1);
    } finally {
      await host.dispose();
    }
  }, 60000);
});

/**
 * NL-013 B5 · the feedback receipt survives the research v1 → v2 upgrade.
 *
 * What is REAL here: the production migration functions — `enableResearchTemplateSchema`
 * and `enableResearchTemplateV2Schema` — on a real SQLite file opened through the
 * production `RevisionStore`, and the production extension and verifier of the
 * feedback namespace. Every receipt in this block is written by the production code
 * and never by hand.
 *
 * What the cases prove:
 *
 * - a genuine extension receipt written over the research v1 chain verifies before the
 *   upgrade, after the upgrade and after the file is closed and opened again;
 * - the receipt row is byte-identical across the upgrade: the v2 migration does not
 *   touch it, and the frozen fingerprint it names is the one of the generation the
 *   receipt was written over;
 * - the frozen fingerprint itself DID move at the upgrade, which is exactly what a
 *   verifier that demanded the live fingerprint could not survive;
 * - a fresh extension on a fresh research v2 database verifies as well;
 * - a fingerprint of another chain, an arbitrary fingerprint, a chain that is not one
 *   of the three allowed shapes and a tampered ancestor digest are all refused;
 * - a v2 migration that fails leaves the receipt and the base state exactly as they
 *   were.
 */

/** The frozen `to_fingerprint` of the research v2 generation, as the migration pins it. */
const RESEARCH_V2_PINNED_FINGERPRINT =
  "b620b4cf7ea3b68dd61678a38a874a4c887fe5403c2606c6d2aea4749b5c0911";

/** The one extension receipt, as its eight columns in the table's own order. */
function feedbackReceipt(db: DatabaseSync): Record<string, unknown> {
  const row = db.prepare("SELECT * FROM nl013_feedback_schema_receipt").get() as
    | Record<string, unknown>
    | undefined;
  if (row === undefined) throw new Error("the extension receipt is missing");
  return row;
}

/** The byte image of the extension receipt: its eight columns, in the table's order. */
function receiptBytes(db: DatabaseSync): string {
  return JSON.stringify(feedbackReceipt(db));
}

/**
 * Rewrites the extension receipt, the way a writer with database access would.
 *
 * The receipt is immutable by a trigger, so the trigger is dropped for the one
 * statement and put back with the shipped DDL text straight afterwards: the namespace
 * the verifier compares against is the one it was, byte for byte.
 */
function tamperReceipt(
  db: DatabaseSync,
  changes: {
    readonly from?: string;
    readonly to?: string;
    readonly chain?: string;
    readonly digest?: string;
  },
): void {
  const row = feedbackReceipt(db);
  db.exec("DROP TRIGGER nl013_feedback_schema_receipt_no_update");
  db.prepare(
    "UPDATE nl013_feedback_schema_receipt SET from_fingerprint=?, to_fingerprint=?, ancestor_chain=?, ancestor_sha256=? WHERE id=?",
  ).run(
    changes.from ?? String(row["from_fingerprint"]),
    changes.to ?? String(row["to_fingerprint"]),
    changes.chain ?? String(row["ancestor_chain"]),
    changes.digest ?? String(row["ancestor_sha256"]),
    NL013_FEEDBACK_RECEIPT_ID,
  );
  db.exec(NL013_FEEDBACK_DDL);
}

/** Puts the genuine receipt back, after a case has tampered with it. */
function restoreReceipt(db: DatabaseSync, genuine: Record<string, unknown>): void {
  tamperReceipt(db, {
    from: String(genuine["from_fingerprint"]),
    to: String(genuine["to_fingerprint"]),
    chain: String(genuine["ancestor_chain"]),
    digest: String(genuine["ancestor_sha256"]),
  });
}

/** A real database at one generation, built by the production migrations. */
interface Generation {
  readonly root: string;
  readonly path: string;
  readonly store: RevisionStore;
  close(): void;
  dispose(): Promise<void>;
}

/**
 * Builds a real database at the research v1 or the research v2 generation.
 *
 * The chain is the one the Host runs: the frozen base schema, the personal template
 * and the research template — and, for the v2 case, the research v2 migration on top
 * of them. The database is a real file, so a case can close it and open it again, and
 * every migration runs its production sealed-backup path.
 */
async function generationDatabase(options: { readonly v2?: boolean } = {}): Promise<Generation> {
  const root = await mkdtemp(join(tmpdir(), "narralens-nl013-b5-"));
  const path = join(root, "host.sqlite");
  const store = new RevisionStore(path);
  try {
    store.compose((db) => {
      applyAgentSchema(db);
      enableResearchTemplateSchema(db, path);
      if (options.v2 === true) enableResearchTemplateV2Schema(db, path);
    });
  } catch (error) {
    try {
      store.close();
    } catch {
      /* already closed */
    }
    await rm(root, { recursive: true, force: true });
    throw error;
  }
  return {
    root,
    path,
    store,
    close: () => store.close(),
    dispose: async () => {
      try {
        store.close();
      } catch {
        /* already closed */
      }
      await rm(root, { recursive: true, force: true });
    },
  };
}

describe("NL-013 B5 · the feedback receipt across the research v1 → v2 upgrade", () => {
  it("keeps a genuine v1 receipt byte-identical and verifiable across the v2 upgrade and a reopen", async () => {
    const generation = await generationDatabase();
    try {
      /* (a) The extension on a research-v1 database verifies. */
      generation.store.compose((db) => enableNl013FeedbackSchema(db));
      const v1Bytes = generation.store.compose(receiptBytes);
      const v1Row = generation.store.compose(feedbackReceipt);
      const v1Fingerprint = generation.store.compose((db) => agentSchemaFingerprint(db));
      expect(JSON.parse(String(v1Row["ancestor_chain"]))).toEqual([
        "personal-short-film@1",
        "personal-research-film@1",
      ]);
      expect(String(v1Row["from_fingerprint"])).toBe(v1Fingerprint);
      expect(String(v1Row["to_fingerprint"])).toBe(v1Fingerprint);
      expect(generation.store.compose((db) => verifyNl013FeedbackSchema(db))).toBe(true);

      /* (b) The v2 upgrade. The migration does not touch the extension receipt. */
      generation.store.compose((db) => enableResearchTemplateV2Schema(db, generation.path));
      const v2Bytes = generation.store.compose(receiptBytes);
      const v2Row = generation.store.compose(feedbackReceipt);
      const v2Fingerprint = generation.store.compose((db) => agentSchemaFingerprint(db));
      /* The receipt row is byte-identical: the eight columns are the same values. */
      expect(v2Bytes).toBe(v1Bytes);
      expect(createHash("sha256").update(v2Bytes).digest("hex")).toBe(
        createHash("sha256").update(v1Bytes).digest("hex"),
      );
      /* The frozen fingerprint DID move at the upgrade — this is the fact the old
         single-value rule could not survive: it demanded the live fingerprint from a
         receipt that names the generation it was written over. */
      expect(v2Fingerprint).not.toBe(v1Fingerprint);
      expect(String(v2Row["to_fingerprint"])).toBe(v1Fingerprint);
      expect(String(v2Row["to_fingerprint"])).not.toBe(v2Fingerprint);
      /* The receipt still verifies after the upgrade. */
      expect(generation.store.compose((db) => verifyNl013FeedbackSchema(db))).toBe(true);
      /* The extension is idempotent on the upgraded database: it verifies and writes
         nothing at all. */
      expect(() => generation.store.compose((db) => enableNl013FeedbackSchema(db))).not.toThrow();
      expect(generation.store.compose(receiptBytes)).toBe(v1Bytes);

      /* The file is closed and opened again: the receipt still verifies. */
      generation.close();
      const reopened = new RevisionStore(generation.path);
      try {
        expect(reopened.compose((db) => verifyNl013FeedbackSchema(db))).toBe(true);
        expect(reopened.compose(receiptBytes)).toBe(v1Bytes);
        expect(() => reopened.compose((db) => enableNl013FeedbackSchema(db))).not.toThrow();
        expect(reopened.compose(receiptBytes)).toBe(v1Bytes);
      } finally {
        reopened.close();
      }
    } finally {
      await generation.dispose();
    }
  }, 120000);

  it("verifies a fresh extension on a fresh research-v2 database", async () => {
    const generation = await generationDatabase({ v2: true });
    try {
      /* (c) The extension is created on a database that is already at v2. */
      generation.store.compose((db) => enableNl013FeedbackSchema(db));
      const row = generation.store.compose(feedbackReceipt);
      const live = generation.store.compose((db) => agentSchemaFingerprint(db));
      expect(live).toBe(RESEARCH_V2_PINNED_FINGERPRINT);
      expect(String(row["from_fingerprint"])).toBe(live);
      expect(String(row["to_fingerprint"])).toBe(live);
      expect(JSON.parse(String(row["ancestor_chain"]))).toEqual([
        "personal-short-film@1",
        "personal-research-film@1",
      ]);
      expect(generation.store.compose((db) => verifyNl013FeedbackSchema(db))).toBe(true);
      /* And it is idempotent: a second run writes nothing. */
      const bytes = generation.store.compose(receiptBytes);
      expect(() => generation.store.compose((db) => enableNl013FeedbackSchema(db))).not.toThrow();
      expect(generation.store.compose(receiptBytes)).toBe(bytes);
    } finally {
      await generation.dispose();
    }
  }, 120000);

  it("refuses a foreign or arbitrary fingerprint and a tampered ancestry", async () => {
    const generation = await generationDatabase({ v2: true });
    try {
      generation.store.compose((db) => enableNl013FeedbackSchema(db));
      const genuine = generation.store.compose(feedbackReceipt);
      const genuineBytes = generation.store.compose(receiptBytes);
      const personal = generation.store.compose(
        (db) =>
          db.prepare("SELECT to_fingerprint FROM personal_template_schema_receipt").get() as {
            to_fingerprint: string;
          },
      );
      const base = generation.store.compose(
        (db) =>
          db.prepare("SELECT schema_fingerprint FROM agent_driven_schema_receipt").get() as {
            schema_fingerprint: string;
          },
      );

      /* (d) An arbitrary fingerprint: refused. */
      generation.store.compose((db) =>
        tamperReceipt(db, { from: "f".repeat(64), to: "f".repeat(64) }),
      );
      expect(generation.store.compose((db) => verifyNl013FeedbackSchema(db))).toBe(false);
      expect(() => generation.store.compose((db) => enableNl013FeedbackSchema(db))).toThrow();
      generation.store.compose((db) => restoreReceipt(db, genuine));
      expect(generation.store.compose((db) => verifyNl013FeedbackSchema(db))).toBe(true);

      /* (d) The fingerprint of ANOTHER chain: refused, even though it is a real
         fingerprint of a real generation of this database. */
      generation.store.compose((db) =>
        tamperReceipt(db, { from: personal.to_fingerprint, to: personal.to_fingerprint }),
      );
      expect(generation.store.compose((db) => verifyNl013FeedbackSchema(db))).toBe(false);
      generation.store.compose((db) => restoreReceipt(db, genuine));

      generation.store.compose((db) =>
        tamperReceipt(db, { from: base.schema_fingerprint, to: base.schema_fingerprint }),
      );
      expect(generation.store.compose((db) => verifyNl013FeedbackSchema(db))).toBe(false);
      generation.store.compose((db) => restoreReceipt(db, genuine));

      /* (e) A chain that is not one of the three allowed shapes: refused. */
      generation.store.compose((db) =>
        tamperReceipt(db, {
          chain: JSON.stringify(["personal-research-film@1", "personal-short-film@1"]),
        }),
      );
      expect(generation.store.compose((db) => verifyNl013FeedbackSchema(db))).toBe(false);
      generation.store.compose((db) => restoreReceipt(db, genuine));

      /* (e) A chain that is allowed but shorter than the receipt's own: refused,
         because the ancestor digest no longer matches the chain it names. */
      generation.store.compose((db) =>
        tamperReceipt(db, { chain: JSON.stringify(["personal-short-film@1"]) }),
      );
      expect(generation.store.compose((db) => verifyNl013FeedbackSchema(db))).toBe(false);
      generation.store.compose((db) => restoreReceipt(db, genuine));

      /* (e) A tampered ancestor digest: refused. */
      generation.store.compose((db) =>
        tamperReceipt(db, { digest: "0".repeat(64) }),
      );
      expect(generation.store.compose((db) => verifyNl013FeedbackSchema(db))).toBe(false);
      expect(() => generation.store.compose((db) => enableNl013FeedbackSchema(db))).toThrow();
      generation.store.compose((db) => restoreReceipt(db, genuine));

      /* The genuine receipt is genuine again, byte for byte. */
      expect(generation.store.compose(receiptBytes)).toBe(genuineBytes);
      expect(generation.store.compose((db) => verifyNl013FeedbackSchema(db))).toBe(true);
    } finally {
      await generation.dispose();
    }
  }, 120000);

  it("leaves the receipt and the base state intact when the v2 migration fails", async () => {
    const generation = await generationDatabase();
    try {
      generation.store.compose((db) => enableNl013FeedbackSchema(db));
      const bytes = generation.store.compose(receiptBytes);
      const fingerprint = generation.store.compose((db) => agentSchemaFingerprint(db));

      /* (f) The v2 migration fails inside its own transaction. */
      expect(() =>
        generation.store.compose((db) =>
          enableResearchTemplateV2Schema(db, generation.path, {
            beforeReceipt: () => {
              throw new Error("the v2 migration failed before its receipt");
            },
          }),
        ),
      ).toThrow();

      /* The receipt is exactly as it was, and the frozen namespace did not move. */
      expect(generation.store.compose(receiptBytes)).toBe(bytes);
      expect(generation.store.compose((db) => agentSchemaFingerprint(db))).toBe(fingerprint);
      /* The v2 namespace was rolled back with the transaction. */
      const v2Objects = generation.store.compose(
        (db) =>
          Number(
            (
              db
                .prepare("SELECT count(*) AS n FROM sqlite_schema WHERE name GLOB 'research_template_v2*'")
                .get() as { n: number }
            ).n,
          ),
      );
      expect(v2Objects).toBe(0);
      /* And the extension still verifies on the untouched database. */
      expect(generation.store.compose((db) => verifyNl013FeedbackSchema(db))).toBe(true);
      expect(() => generation.store.compose((db) => enableNl013FeedbackSchema(db))).not.toThrow();
      expect(generation.store.compose(receiptBytes)).toBe(bytes);
    } finally {
      await generation.dispose();
    }
  }, 120000);
});
