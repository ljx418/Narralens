/**
 * NL-013 MAJOR 1 · the refusal and the stale projection of the two reads.
 *
 * What is REAL here: the `RevisionStore` on a real SQLite file, the frozen CP-A0
 * schema with the real NL-013 namespace on top of it, the real
 * `ProductSqliteRepository` on the same connection, the real `Nl013FeedbackService`
 * — the class the Host's route handlers call — and the frozen wire contract, which
 * every answer of this file is validated against.
 *
 * What is NOT exercised here: the HTTP route end-to-end wiring and the real
 * `CommittedChapterFacts` provider, which needs a committed native source on disk.
 * The facts provider is the production seam, and this file drives it into every
 * failure the production provider can raise; the classification of those failures
 * is the production classification of `nl013-chapter-facts.ts`.
 *
 * What the cases prove:
 *
 * - a failure of the committed source is a NAMED refusal of the frozen closed set,
 *   and the refusal carries no snapshot facts at all;
 * - the reason is EXACT: a failure that names `invalid_facts` is not renamed into
 *   `source_missing`, and a failure that names no reason is not a refusal at all;
 * - the feedback read NEVER loses a stored fact because the current source cannot
 *   be read: the fact is returned, its anchor is stale with the exact reason, and
 *   the projection names a REAL committed snapshot — never an empty snapshot id, a
 *   zero digest or a zero revision, which the frozen schema rejects;
 * - the header and the facts belong to ONE committed snapshot: the pointer is read
 *   after the preparation, never before it, and a pointer that moved while the facts
 *   were prepared leads to a fresh preparation, not to a mixture.
 */

import { describe, it, expect } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { RevisionStore } from "../../../src/host/projects/revision-store.js";
import { ProductSqliteRepository } from "../../../src/host/agent-driven/product-sqlite-repository.js";
import { applyAgentSchema } from "../../../src/host/agent-driven/agent-schema.js";
import { enableNl013FeedbackSchema } from "../../../src/host/agent-driven/nl013-feedback-store.js";
import {
  Nl013FeedbackService,
  type Nl013Principal,
} from "../../../src/host/agent-driven/nl013-feedback-service.js";
import {
  ChapterFactsUnavailable,
  ChapterRunMissing,
  CommittedChapterFacts,
  sourceRefusalReason,
  type ChapterFactsProvider,
  type PreparedChapterFacts,
} from "../../../src/host/agent-driven/nl013-chapter-facts.js";
import type { ProductRepository, ProductTransaction } from "../../../src/host/creative/product-repository.js";
import type { CommittedSnapshotAuthority } from "../../../src/host/agent-driven/committed-snapshot-authority.js";
import { RetainedNativeError } from "../../../src/host/agent-driven/retained-native-closure.js";
import { ProductError } from "../../../src/host/creative/trusted-context.js";
import { CHAPTER_FACTS_FORMAT, type ChapterFactsInput } from "../../../src/host/agent-driven/chapter-index.js";
import { validateAgentRouteOutput } from "../../../src/contracts/agent-driven-validator.js";

const PROJECT = "project_nl013m1refusal";
const RUN = "run_nl013m1refusal";
const OWNER: Nl013Principal = { principal_id: "owner", channel: "trusted_ui" };
const TARGET_FORMAT = "narralens.feedback-anchor-target@1" as const;
const SNAPSHOT_ONE = "a".repeat(64);
const DIGEST_ONE = "b".repeat(64);
const SNAPSHOT_TWO = "c".repeat(64);
const DIGEST_TWO = "d".repeat(64);
const SNAPSHOT_THREE = "e".repeat(64);
const DIGEST_THREE = "f".repeat(64);
/** The shot a feedback of this file is anchored to. */
const TARGET_SHOT = "shot-two";

interface Shot {
  readonly shot_id: string;
  readonly paragraph_id: string;
  readonly duration_frames: number;
}

/** The state of the committed board, so a case can move it and read it again. */
interface Board {
  snapshot_id: string;
  source_digest: string;
  revision: number;
  shots: Shot[];
}

const BOARD_ONE: Board = {
  snapshot_id: SNAPSHOT_ONE,
  source_digest: DIGEST_ONE,
  revision: 1,
  shots: [
    { shot_id: "shot-one", paragraph_id: "p-one", duration_frames: 120 },
    { shot_id: TARGET_SHOT, paragraph_id: "p-two", duration_frames: 180 },
  ],
};

/** The facts of one board, in the shape the production provider produces. */
function factsOf(projectId: string, board: Board): ChapterFactsInput {
  const paragraphs: string[] = [];
  for (const shot of board.shots) {
    if (!paragraphs.includes(shot.paragraph_id)) paragraphs.push(shot.paragraph_id);
  }
  return {
    format: CHAPTER_FACTS_FORMAT,
    project_id: projectId,
    snapshot_id: board.snapshot_id,
    source_digest: board.source_digest,
    revision: board.revision,
    fps: 30,
    script: { paragraphs: paragraphs.map((paragraph_id) => ({ paragraph_id })) },
    storyboard: {
      shots: board.shots.map((shot) => ({
        shot_id: shot.shot_id,
        paragraph_id: shot.paragraph_id,
        duration_frames: shot.duration_frames,
      })),
    },
  };
}

/** The controls of the facts provider: what it raises and what it returns. */
interface ProviderControl {
  /** The failure the preparation raises. `null` prepares normally. */
  failure: Error | null;
  /** The facts the preparation returns. */
  facts: ChapterFactsInput;
  /** Runs BEFORE the facts of the attempt are taken. */
  beforeFacts?: (attempt: number) => void;
  /** Runs AFTER the facts of the attempt were taken. */
  afterFacts?: (attempt: number) => void;
  /** How many times the preparation was called. */
  attempts: number;
  /**
   * The number of the prepared set that was released, once per release. A set that
   * is released twice appears twice.
   */
  releases: number[];
}

interface Harness {
  readonly service: Nl013FeedbackService;
  readonly revisions: RevisionStore;
  readonly control: ProviderControl;
  readonly board: Board;
  /** Moves the committed board and the pointer, the way a new snapshot would. */
  commit(next: Partial<Board>): void;
  /** Removes the pointer of the project: there is no active commit any more. */
  dropPointer(): void;
  /** The counts, read from the database itself. */
  counts(): { facts: number; resolutions: number };
  dispose(): Promise<void>;
}

async function harness(): Promise<Harness> {
  const root = await mkdtemp(join(tmpdir(), "narralens-nl013-m1-"));
  const path = join(root, "host.sqlite");
  const revisions = new RevisionStore(path);
  const repository = new ProductSqliteRepository(revisions);
  const board: Board = { ...BOARD_ONE, shots: BOARD_ONE.shots.map((shot) => ({ ...shot })) };

  revisions.compose((db) => {
    applyAgentSchema(db);
    const at = "2026-12-11T00:00:00.000Z";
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
    ).run(PROJECT, board.revision, board.snapshot_id, board.source_digest, "txn_1", at);
    enableNl013FeedbackSchema(db);
  });

  const control: ProviderControl = {
    failure: null,
    facts: factsOf(PROJECT, board),
    attempts: 0,
    releases: [],
  };

  const provider: ChapterFactsProvider = {
    prepare: async (projectId: string): Promise<PreparedChapterFacts> => {
      control.attempts += 1;
      const attempt = control.attempts;
      control.beforeFacts?.(attempt);
      const facts = control.facts;
      control.afterFacts?.(attempt);
      if (control.failure !== null) throw control.failure;
      return {
        facts,
        release: (): void => {
          control.releases.push(attempt);
        },
      };
    },
  };

  const service = new Nl013FeedbackService({
    repository,
    revisions,
    facts: provider,
    assertOwner: (projectId: string, principalId: string) => {
      if (principalId !== OWNER.principal_id) throw new ProductError("NOT_FOUND", "No owned committed project");
    },
  });

  const commit = (next: Partial<Board>): void => {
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
          "2026-12-11T00:00:00.000Z",
          PROJECT,
        );
    });
    control.facts = factsOf(PROJECT, board);
  };

  const counts = (): { facts: number; resolutions: number } =>
    revisions.compose((db) => {
      const handle = db as { prepare: (sql: string) => { get: (...args: unknown[]) => unknown } };
      const one = (sql: string, ...args: unknown[]): number =>
        Number((handle.prepare(sql).get(...args) as { n: number }).n);
      return {
        facts: one("SELECT count(*) AS n FROM nl013_feedback_fact WHERE project_id=?", PROJECT),
        resolutions: one("SELECT count(*) AS n FROM nl013_feedback_resolution WHERE project_id=?", PROJECT),
      };
    });

  return {
    service,
    revisions,
    control,
    board,
    commit,
    dropPointer: () => {
      revisions.compose((db) => {
        const handle = db as { prepare: (sql: string) => { run: (...args: unknown[]) => unknown } };
        handle.prepare("DELETE FROM active_commit WHERE project_id=?").run(PROJECT);
      });
    },
    counts,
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
function createRequest(board: Board, body: string, key: string) {
  return {
    meta: { idempotency_key: key, correlation_id: key },
    project_id: PROJECT,
    run_id: RUN,
    snapshot_id: board.snapshot_id,
    source_digest: board.source_digest,
    revision: board.revision,
    target: { format: TARGET_FORMAT, kind: "shot" as const, shot_id: TARGET_SHOT },
    body,
  };
}

/** The failure of a committed source, as the production provider raises it. */
function sourceFailure(
  reason: "source_missing" | "invalid_facts" | "version_incompatible",
  message: string,
): ChapterFactsUnavailable {
  return new ChapterFactsUnavailable(reason, new ProductError("REVISION_CONFLICT", message));
}

/**
 * The production facts provider, over the authority and the run of the case.
 *
 * The repository, the revision store and the authority are the three seams the
 * production provider reads; everything else is the production code itself.
 */
function committedFactsOf(options: {
  readonly run: unknown;
  readonly commit: unknown;
  readonly acquire: () => Promise<unknown>;
}): CommittedChapterFacts {
  return new CommittedChapterFacts({
    repository: {
      transaction: async (work: (tx: ProductTransaction) => unknown) =>
        work({
          get: (table: string) => (table === "run" ? options.run : null),
        } as unknown as ProductTransaction),
    } as unknown as ProductRepository,
    revisions: { activeCommit: () => options.commit } as unknown as RevisionStore,
    snapshots: {
      acquireNativeFacts: (async () => options.acquire()) as unknown as CommittedSnapshotAuthority["acquireNativeFacts"],
    } as unknown as CommittedSnapshotAuthority,
  });
}

/** The committed snapshot the production provider reads against. */
const PRODUCTION_COMMIT = {
  project_id: PROJECT,
  revision: 1,
  snapshot_id: SNAPSHOT_ONE,
  source_digest: DIGEST_ONE,
  engine: "openfilm",
  transaction_id: "txn_1",
  created_at: "2026-12-11T00:00:00.000Z",
};

/** The code of a refused call, or the name of the absence of one. */
async function codeOf(run: () => Promise<unknown>): Promise<string> {
  try {
    await run();
    return "NO_ERROR";
  } catch (error) {
    return (error as { code?: unknown }).code === undefined ? "NO_CODE" : String((error as { code: unknown }).code);
  }
}

/** The failure a call raised, or `null` when it did not raise one. */
async function failureOf(run: () => Promise<unknown>): Promise<unknown> {
  try {
    await run();
    return null;
  } catch (error) {
    return error;
  }
}

describe("NL-013 MAJOR 1 · the refusal and the stale projection of the two reads", () => {
  it("answers a failure of the committed source with the frozen refusal and no snapshot facts", async () => {
    const host = await harness();
    try {
      host.control.failure = sourceFailure("source_missing", "The project has no committed snapshot");
      const answer = await host.service.readChapterIndex({ project_id: PROJECT, run_id: RUN }, OWNER);
      expect(answer.status).toBe("refused");
      if (answer.status !== "refused") throw new Error("not refused");
      expect(answer.reason).toBe("source_missing");
      /* A refusal names the reason and NOTHING else: it never carries a snapshot. */
      expect(Object.keys(answer).sort()).toEqual(["project_id", "reason", "run_id", "status"]);
      expect(() => validateAgentRouteOutput("chapter.index.read", answer)).not.toThrow();
    } finally {
      await host.dispose();
    }
  }, 60000);

  it("names the EXACT reason of the source and never renames a failure into source_missing", async () => {
    const host = await harness();
    try {
      for (const reason of ["source_missing", "invalid_facts", "version_incompatible"] as const) {
        host.control.failure = sourceFailure(reason, `The committed source failed: ${reason}`);
        const answer = await host.service.readChapterIndex({ project_id: PROJECT, run_id: RUN }, OWNER);
        expect(answer.status).toBe("refused");
        if (answer.status !== "refused") throw new Error("not refused");
        expect(answer.reason).toBe(reason);
        expect(() => validateAgentRouteOutput("chapter.index.read", answer)).not.toThrow();
      }
    } finally {
      await host.dispose();
    }
  }, 60000);

  it("does not turn an unexpected exception into a refusal", async () => {
    const host = await harness();
    try {
      /* An exception that names no reason is an error of the Host: it is not
       * dressed up as a missing source. */
      host.control.failure = new Error("the host is out of memory");
      await expect(
        host.service.readChapterIndex({ project_id: PROJECT, run_id: RUN }, OWNER),
      ).rejects.toThrow(/out of memory/);

      /* A host resource refusal is not a refusal of the source either. */
      host.control.failure = new ProductError("HOST_RESOURCE_EXHAUSTED", "The host ran out of a resource");
      expect(
        await codeOf(() => host.service.readChapterIndex({ project_id: PROJECT, run_id: RUN }, OWNER)),
      ).toBe("HOST_RESOURCE_EXHAUSTED");
    } finally {
      await host.dispose();
    }
  }, 60000);

  it("keeps the absence of a run an absence and not a refusal of the source", async () => {
    const host = await harness();
    try {
      host.control.failure = new ChapterRunMissing(new ProductError("NOT_FOUND", "No such run"));
      expect(
        await codeOf(() => host.service.readChapterIndex({ project_id: PROJECT, run_id: RUN }, OWNER)),
      ).toBe("NOT_FOUND");
    } finally {
      await host.dispose();
    }
  }, 60000);

  it("keeps the stored feedback when the source fails and names the exact stale reason", async () => {
    const host = await harness();
    try {
      const created = await host.service.createFeedback(
        createRequest(host.board, "这一段的开场画面与后一句对不上。", "nl013-m1-retained"),
        OWNER,
      );
      const feedbackId = created.item.feedback.feedback_id;

      /* The source fails now: the fact is still there, and the anchor is stale with
       * the reason the failure named. */
      host.control.failure = sourceFailure("invalid_facts", "The committed board is not readable");
      const read = await host.service.readFeedback({ project_id: PROJECT }, OWNER);
      expect(read.items.length).toBe(1);
      const entry = read.items[0]!;
      expect(entry.item.feedback.feedback_id).toBe(feedbackId);
      expect(entry.item.feedback.body).toBe("这一段的开场画面与后一句对不上。");
      expect(entry.current_projection.anchor_resolution.state).toBe("stale");
      if (entry.current_projection.anchor_resolution.state !== "stale") throw new Error("not stale");
      expect(entry.current_projection.anchor_resolution.reason).toBe("invalid_facts");
      /* The projection names the committed snapshot that is current: a real name, a
       * real digest and a real revision. */
      expect(entry.current_projection.snapshot_id).toBe(SNAPSHOT_ONE);
      expect(entry.current_projection.source_digest).toBe(DIGEST_ONE);
      expect(entry.current_projection.project_revision).toBe(1);
      /* The whole answer is a valid answer of the frozen contract. */
      expect(() => validateAgentRouteOutput("feedback.read", read)).not.toThrow();
      /* Nothing was written by the read. */
      expect(host.counts()).toEqual({ facts: 1, resolutions: 0 });
    } finally {
      await host.dispose();
    }
  }, 60000);

  it("never answers with an empty snapshot id when there is no active commit", async () => {
    const host = await harness();
    try {
      const created = await host.service.createFeedback(
        createRequest(host.board, "工程没有提交快照了，这条意见还在。", "nl013-m1-no-commit"),
        OWNER,
      );
      const feedbackId = created.item.feedback.feedback_id;

      /* There is no active commit any more, and the source cannot be prepared. */
      host.dropPointer();
      host.control.failure = sourceFailure("source_missing", "The project has no committed snapshot");
      const read = await host.service.readFeedback({ project_id: PROJECT }, OWNER);
      expect(read.items.length).toBe(1);
      const entry = read.items[0]!;
      expect(entry.item.feedback.feedback_id).toBe(feedbackId);
      expect(entry.current_projection.anchor_resolution.state).toBe("stale");
      if (entry.current_projection.anchor_resolution.state !== "stale") throw new Error("not stale");
      expect(entry.current_projection.anchor_resolution.reason).toBe("source_missing");
      /* The header names the committed snapshot the FACT was recorded against — a
       * real one. It is never an empty name, a zero digest or a zero revision. */
      expect(entry.current_projection.snapshot_id).toBe(created.item.feedback.snapshot_id);
      expect(entry.current_projection.snapshot_id.length).toBeGreaterThan(0);
      expect(entry.current_projection.source_digest).toBe(created.item.feedback.source_digest);
      expect(entry.current_projection.project_revision).toBe(created.item.feedback.revision);
      expect(entry.current_projection.project_revision).toBeGreaterThan(0);
      /* The answer is valid: the frozen schema rejects the empty name the older
       * projection answered with, and it would have taken the whole read with it. */
      expect(() => validateAgentRouteOutput("feedback.read", read)).not.toThrow();
    } finally {
      await host.dispose();
    }
  }, 60000);

  it("the pre-fix projection answered with an empty snapshot id, and the frozen schema rejects that answer", async () => {
    /* The shape the older projection produced when there was no commit: an empty
     * snapshot id, a zero revision and a zero digest. The frozen contract requires
     * a real committed snapshot, so the WHOLE read was rejected — and the stored
     * feedback was lost with it. */
    const preFix = {
      items: [
        {
          item: {
            feedback: {
              feedback_id: "feedback-prefixtest",
              project_id: PROJECT,
              run_id: RUN,
              snapshot_id: SNAPSHOT_ONE,
              source_digest: DIGEST_ONE,
              revision: 1,
              target: { format: TARGET_FORMAT, kind: "shot", shot_id: TARGET_SHOT },
              observed_start_frame: 0,
              observed_end_frame_exclusive: 180,
              body: "这一段的开场画面与后一句对不上。",
              created_by: OWNER.principal_id,
              created_at: "2026-12-11T00:00:00.000Z",
            },
            resolution: null,
          },
          current_projection: {
            snapshot_id: "",
            project_revision: 0,
            source_digest: "0".repeat(64),
            anchor_resolution: { state: "stale", feedback_id: "feedback-prefixtest", reason: "source_missing" },
          },
        },
      ],
      next_after_feedback_id: null,
    };
    expect(() => validateAgentRouteOutput("feedback.read", preFix)).toThrow();
  }, 60000);

  it("binds the header to the prepared facts and never to a pointer sampled before the preparation", async () => {
    const host = await harness();
    try {
      await host.service.createFeedback(
        createRequest(host.board, "指针在准备期间移动了。", "nl013-m1-movement"),
        OWNER,
      );

      /* The pointer moves WHILE the facts are prepared: the facts of the attempt are
       * the ones of the new snapshot, and the pointer names the new snapshot too.
       * A header that was sampled before the preparation would name the old one, and
       * the answer would mix two authorities. */
      let moved = 0;
      host.control.beforeFacts = (): void => {
        moved += 1;
        if (moved !== 1) return;
        host.commit({
          revision: 2,
          snapshot_id: SNAPSHOT_TWO,
          source_digest: DIGEST_TWO,
          shots: host.board.shots.filter((shot) => shot.shot_id !== TARGET_SHOT),
        });
      };
      const read = await host.service.readFeedback({ project_id: PROJECT }, OWNER);
      const entry = read.items[0]!;
      /* The header is the snapshot of the FACTS: revision 2, and the anchor of the
       * new snapshot, whose target is gone. */
      expect(entry.current_projection.snapshot_id).toBe(SNAPSHOT_TWO);
      expect(entry.current_projection.source_digest).toBe(DIGEST_TWO);
      expect(entry.current_projection.project_revision).toBe(2);
      expect(entry.current_projection.anchor_resolution.state).toBe("stale");
      if (entry.current_projection.anchor_resolution.state !== "stale") throw new Error("not stale");
      expect(entry.current_projection.anchor_resolution.reason).toBe("not_found");
      expect(() => validateAgentRouteOutput("feedback.read", read)).not.toThrow();
    } finally {
      await host.dispose();
    }
  }, 60000);

  it("prepares the facts again when the pointer moved after they were taken", async () => {
    const host = await harness();
    try {
      await host.service.createFeedback(
        createRequest(host.board, "指针在取到事实之后移动了。", "nl013-m1-movement-2"),
        OWNER,
      );

      /* The facts of the attempt are the OLD ones, and the pointer moves right
       * after they were taken. The answer must belong to the pointer that is
       * current when it is given: the facts are prepared once more. */
      let moved = 0;
      host.control.afterFacts = (): void => {
        moved += 1;
        if (moved !== 1) return;
        host.commit({
          revision: 2,
          snapshot_id: SNAPSHOT_TWO,
          source_digest: DIGEST_TWO,
          shots: host.board.shots.filter((shot) => shot.shot_id !== TARGET_SHOT),
        });
      };
      const read = await host.service.readFeedback({ project_id: PROJECT }, OWNER);
      const entry = read.items[0]!;
      expect(host.control.attempts).toBeGreaterThan(1);
      expect(entry.current_projection.snapshot_id).toBe(SNAPSHOT_TWO);
      expect(entry.current_projection.project_revision).toBe(2);
      expect(entry.current_projection.anchor_resolution.state).toBe("stale");
      if (entry.current_projection.anchor_resolution.state !== "stale") throw new Error("not stale");
      expect(entry.current_projection.anchor_resolution.reason).toBe("not_found");
      expect(() => validateAgentRouteOutput("feedback.read", read)).not.toThrow();
    } finally {
      await host.dispose();
    }
  }, 60000);

  it("does not change the write path: a failed preparation still writes nothing", async () => {
    const host = await harness();
    try {
      host.control.failure = sourceFailure("source_missing", "The project has no committed snapshot");
      /* The write path keeps its own error and its own status. */
      expect(
        await codeOf(() => host.service.createFeedback(createRequest(host.board, "写不进去。", "nl013-m1-write"), OWNER)),
      ).toBe("REVISION_CONFLICT");
      expect(host.counts()).toEqual({ facts: 0, resolutions: 0 });
    } finally {
      await host.dispose();
    }
  }, 60000);

  it("names only the failures of the source and leaves every other failure alone", () => {
    /* A classified failure of the source keeps its own reason. */
    expect(
      sourceRefusalReason(
        new ChapterFactsUnavailable("invalid_facts", new ProductError("REVISION_CONFLICT", "The board is not readable")),
      ),
    ).toBe("invalid_facts");
    /* The known failures of the committed source are named, whatever raised them. */
    expect(
      sourceRefusalReason(new ProductError("REVISION_CONFLICT", "The committed snapshot facts or bytes changed")),
    ).toBe("source_missing");
    expect(sourceRefusalReason(new ProductError("NOT_FOUND", "No owned committed snapshot"))).toBe("source_missing");
    expect(
      sourceRefusalReason(
        new ProductError("CAPABILITY_UNAVAILABLE", "This snapshot has no registered created-source producer"),
      ),
    ).toBe("source_missing");
    /* An absence of a run is an absence, and a failure of the Host is not a
     * failure of the source. */
    expect(sourceRefusalReason(new ProductError("NOT_FOUND", "No such run"))).toBeNull();
    expect(sourceRefusalReason(new ProductError("HOST_RESOURCE_EXHAUSTED", "no resource"))).toBeNull();
    expect(sourceRefusalReason(new Error("boom"))).toBeNull();
  });

  it("the production facts provider names every failure of the committed source", async () => {
    const commit = {
      project_id: PROJECT,
      revision: 1,
      snapshot_id: SNAPSHOT_ONE,
      source_digest: DIGEST_ONE,
      engine: "openfilm",
      transaction_id: "txn_1",
      created_at: "2026-12-11T00:00:00.000Z",
    };
    const providerOf = (options: {
      failure: unknown;
      run: unknown;
      commit: unknown;
    }): CommittedChapterFacts =>
      new CommittedChapterFacts({
        repository: {
          transaction: async (work: (tx: ProductTransaction) => unknown) =>
            work({
              get: (table: string) => (table === "run" ? options.run : null),
            } as unknown as ProductTransaction),
        } as unknown as ProductRepository,
        revisions: { activeCommit: () => options.commit } as unknown as RevisionStore,
        snapshots: {
          acquireNativeFacts: async () => {
            throw options.failure;
          },
        } as unknown as CommittedSnapshotAuthority,
      });
    const run = { scope_json: {} };

    /* The bytes of the committed source moved: the source is not usable, and the
     * code and the message of the cause are kept. */
    const moved = await providerOf({
      failure: new ProductError("REVISION_CONFLICT", "The committed snapshot facts or bytes changed"),
      run,
      commit,
    })
      .prepare(PROJECT, RUN, OWNER.principal_id)
      .catch((error: unknown) => error);
    expect(moved).toBeInstanceOf(ChapterFactsUnavailable);
    expect((moved as ChapterFactsUnavailable).reason).toBe("source_missing");
    expect((moved as ChapterFactsUnavailable).code).toBe("REVISION_CONFLICT");
    expect((moved as ChapterFactsUnavailable).message).toBe("The committed snapshot facts or bytes changed");

    /* The producer of the snapshot is not registered: the source has no facts. */
    const unregistered = await providerOf({
      failure: new ProductError(
        "CAPABILITY_UNAVAILABLE",
        "This snapshot has no registered created-source producer",
      ),
      run,
      commit,
    })
      .prepare(PROJECT, RUN, OWNER.principal_id)
      .catch((error: unknown) => error);
    expect((unregistered as ChapterFactsUnavailable).reason).toBe("source_missing");
    expect((unregistered as ChapterFactsUnavailable).code).toBe("CAPABILITY_UNAVAILABLE");

    /* A failure of the Host is not renamed into a failure of the source. */
    const exhausted = await providerOf({
      failure: new ProductError("HOST_RESOURCE_EXHAUSTED", "Committed snapshot verification could not complete"),
      run,
      commit,
    })
      .prepare(PROJECT, RUN, OWNER.principal_id)
      .catch((error: unknown) => error);
    expect(exhausted).not.toBeInstanceOf(ChapterFactsUnavailable);
    expect((exhausted as ProductError).code).toBe("HOST_RESOURCE_EXHAUSTED");

    /* There is no committed snapshot at all: the source is missing. */
    const noCommit = await providerOf({ failure: new Error("never reached"), run, commit: undefined })
      .prepare(PROJECT, RUN, OWNER.principal_id)
      .catch((error: unknown) => error);
    expect(noCommit).toBeInstanceOf(ChapterFactsUnavailable);
    expect((noCommit as ChapterFactsUnavailable).reason).toBe("source_missing");
    expect((noCommit as ChapterFactsUnavailable).code).toBe("REVISION_CONFLICT");

    /* The run is not there: it is an absence, and not a refusal of the source. */
    const noRun = await providerOf({ failure: new Error("never reached"), run: null, commit })
      .prepare(PROJECT, RUN, OWNER.principal_id)
      .catch((error: unknown) => error);
    expect(noRun).toBeInstanceOf(ChapterRunMissing);
    expect((noRun as ChapterRunMissing).code).toBe("NOT_FOUND");
    expect(sourceRefusalReason(noRun)).toBeNull();
  });

  it("does not rename an unknown failure of a known code into a failure of the source", async () => {
    const host = await harness();
    try {
      /* The SAME codes the production authority uses, with messages it never
       * raises. They are ordinary failures of the Host, and they are propagated
       * unchanged — the very same error object comes out of the read. */
      const unknowns: ProductError[] = [
        new ProductError("REVISION_CONFLICT", "The committed snapshot is held by another Host"),
        new ProductError("REVISION_CONFLICT", "The project has no committed snapshot at all"),
        new ProductError("NOT_FOUND", "The commit row of another project is not there"),
        new ProductError("CAPABILITY_UNAVAILABLE", "The capture adapter of this Host is not installed"),
      ];
      for (const unknown of unknowns) {
        expect(sourceRefusalReason(unknown)).toBeNull();
        host.control.failure = unknown;
        const raised = await failureOf(() =>
          host.service.readChapterIndex({ project_id: PROJECT, run_id: RUN }, OWNER),
        );
        expect(raised).toBe(unknown);
        expect(raised).not.toBeInstanceOf(ChapterFactsUnavailable);
      }
    } finally {
      await host.dispose();
    }
  }, 60000);

  it("does not rename a failure of the same code into a failure of the source", async () => {
    /* The production classification of the same unknown failures: they are NOT
     * folded into `source_missing`, and they keep their own code and message. */
    const unknowns: ProductError[] = [
      new ProductError("REVISION_CONFLICT", "The committed snapshot is held by another Host"),
      new ProductError("NOT_FOUND", "The commit row of another project is not there"),
      new ProductError("CAPABILITY_UNAVAILABLE", "The capture adapter of this Host is not installed"),
    ];
    for (const unknown of unknowns) {
      const provider = committedFactsOf({
        run: { scope_json: {} },
        commit: PRODUCTION_COMMIT,
        acquire: async () => {
          throw unknown;
        },
      });
      const raised = await failureOf(() => provider.prepare(PROJECT, RUN, OWNER.principal_id));
      expect(raised).toBe(unknown);
      expect(raised).not.toBeInstanceOf(ChapterFactsUnavailable);
      expect(sourceRefusalReason(raised)).toBeNull();
    }
  }, 60000);

  it("keeps the lifecycle refusals of the lease as they are", async () => {
    const host = await harness();
    try {
      /* The lifecycle and the capability of the lease are the Host's own: a closed
       * closure, a closure that cannot say what it holds, a busy closure and a
       * descriptor this Host never issued are NOT failures of the committed
       * source, and none of them is renamed into one. */
      const lifecycle: RetainedNativeError[] = [
        new RetainedNativeError("NATIVE_CLOSURE_CLOSED", "The retained closure is closed"),
        new RetainedNativeError("NATIVE_CLOSURE_UNCERTAIN", "The retained closure cannot say what it holds"),
        new RetainedNativeError("NATIVE_CLOSURE_BUSY", "The retained closure still has accepted work in flight"),
        new RetainedNativeError(
          "NATIVE_CLOSURE_CAPABILITY_INVALID",
          "The retained file is not one this closure issued",
        ),
      ];
      for (const refusal of lifecycle) {
        expect(sourceRefusalReason(refusal)).toBeNull();
        host.control.failure = refusal;
        const raised = await failureOf(() =>
          host.service.readChapterIndex({ project_id: PROJECT, run_id: RUN }, OWNER),
        );
        expect(raised).toBe(refusal);
        expect(raised).not.toBeInstanceOf(ChapterFactsUnavailable);

        /* The production classification does the same: it does not fold them. */
        const provider = committedFactsOf({
          run: { scope_json: {} },
          commit: PRODUCTION_COMMIT,
          acquire: async () => {
            throw refusal;
          },
        });
        const classified = await failureOf(() => provider.prepare(PROJECT, RUN, OWNER.principal_id));
        expect(classified).toBe(refusal);
        expect(classified).not.toBeInstanceOf(ChapterFactsUnavailable);
        expect(sourceRefusalReason(classified)).toBeNull();
      }

      /* The refusals of the retained tree that ARE about the committed bytes keep
       * being named: the file is not there. */
      const missing = new RetainedNativeError("NATIVE_CLOSURE_NOT_FOUND", "The retained file is not there");
      expect(sourceRefusalReason(missing)).toBe("source_missing");
      const provider = committedFactsOf({
        run: { scope_json: {} },
        commit: PRODUCTION_COMMIT,
        acquire: async () => {
          throw missing;
        },
      });
      const classified = await failureOf(() => provider.prepare(PROJECT, RUN, OWNER.principal_id));
      expect(classified).toBeInstanceOf(ChapterFactsUnavailable);
      expect((classified as ChapterFactsUnavailable).reason).toBe("source_missing");
    } finally {
      await host.dispose();
    }
  }, 60000);

  it("refuses the read when the pointer moves twice, and releases every prepared set once", async () => {
    const host = await harness();
    try {
      /* The pointer moves AFTER every attempt: the facts of the attempt are never
       * the ones the pointer names. The bounded retry is over and the pointer
       * still does not bind, so the read refuses. */
      let moved = 0;
      host.control.afterFacts = (): void => {
        moved += 1;
        host.commit({
          revision: moved + 1,
          snapshot_id: moved === 1 ? SNAPSHOT_TWO : SNAPSHOT_THREE,
          source_digest: moved === 1 ? DIGEST_TWO : DIGEST_THREE,
          shots: host.board.shots,
        });
      };
      const raised = await failureOf(() =>
        host.service.readChapterIndex({ project_id: PROJECT, run_id: RUN }, OWNER),
      );
      /* The read refuses: an index of a snapshot that is no longer the current one
       * is never answered as the current one. */
      expect(raised).toBeInstanceOf(ProductError);
      expect((raised as ProductError).code).toBe("REVISION_CONFLICT");
      /* No reason was invented for it: the frozen refusal set is unchanged, and
       * the refusal is not dressed up as a failure of the source. */
      expect(sourceRefusalReason(raised)).toBeNull();
      /* The retry is bounded, and EVERY prepared set is released exactly once. */
      expect(host.control.attempts).toBe(2);
      expect(host.control.releases).toEqual([1, 2]);
    } finally {
      await host.dispose();
    }
  }, 60000);

  it("releases the prepared set exactly once on every path of the read", async () => {
    const host = await harness();
    try {
      /* The ready answer: the prepared set is released once. */
      const ready = await host.service.readChapterIndex({ project_id: PROJECT, run_id: RUN }, OWNER);
      expect(ready.status).toBe("ready");
      expect(host.control.releases).toEqual([1]);

      /* The refusal of the facts: the prepared set is released once as well, and
       * the refusal is the one the facts named. */
      host.control.facts = { ...host.control.facts, format: "another-format" };
      const refused = await host.service.readChapterIndex({ project_id: PROJECT, run_id: RUN }, OWNER);
      expect(refused.status).toBe("refused");
      if (refused.status !== "refused") throw new Error("not refused");
      expect(refused.reason).toBe("version_incompatible");
      expect(host.control.releases).toEqual([1, 2]);
    } finally {
      await host.dispose();
    }
  }, 60000);

  it("the production provider releases the lease of a failed reading and holds nothing when the acquisition fails", async () => {
    let released = 0;
    const lease = {
      facts: { snapshot_id: SNAPSHOT_ONE, source_digest: DIGEST_ONE, project_revision: 1 },
      closure: {
        retainFile: async () => ({ relative_path: "draft-plan.json" }),
        readText: async () => {
          throw new RetainedNativeError("NATIVE_CLOSURE_NOT_FOUND", "The retained file is not there");
        },
      },
      release: (): void => {
        released += 1;
      },
    };
    const provider = committedFactsOf({
      run: { scope_json: {} },
      commit: PRODUCTION_COMMIT,
      acquire: async () => lease,
    });
    const raised = await failureOf(() => provider.prepare(PROJECT, RUN, OWNER.principal_id));
    /* The board of the committed snapshot is not there: a failure of the source. */
    expect(raised).toBeInstanceOf(ChapterFactsUnavailable);
    expect((raised as ChapterFactsUnavailable).reason).toBe("source_missing");
    /* The lease of the failed reading is released — exactly once. */
    expect(released).toBe(1);

    /* The ACQUISITION failed: there is no lease at all, and the provider releases
     * nothing it never held. */
    released = 0;
    const acquiring = committedFactsOf({
      run: { scope_json: {} },
      commit: PRODUCTION_COMMIT,
      acquire: async () => {
        throw new ProductError("REVISION_CONFLICT", "The committed snapshot facts or bytes changed");
      },
    });
    const acquired = await failureOf(() => acquiring.prepare(PROJECT, RUN, OWNER.principal_id));
    expect(acquired).toBeInstanceOf(ChapterFactsUnavailable);
    expect((acquired as ChapterFactsUnavailable).reason).toBe("source_missing");
    expect(released).toBe(0);
  }, 60000);
});
