/**
 * NL-011 · the preview selection, anchored to the round's OWN task.
 *
 * WHY THIS EXISTS.
 *
 * The round's preview leg used to look for a preview job the way a person looking at a
 * ledger would: by project, newest job id first. That is not the same question. The round
 * needs the preview that was made FROM THE ROUND'S OWN TASK — the SOURCE_ONLY settlement
 * of the draft task the round itself posted — and a project can hold the previews of
 * several tasks. Ordering by a random job id picks one of them, and the pick is not
 * evidence of anything: the id is random, so the order is not a time and not an
 * ownership.
 *
 * So the selection is anchored. `created_prepared_source.job_id` says which task prepared
 * a source, and `created_preview_input.prepared_source_id` says which preview that source
 * produced. The round's own task job id and the round's own project id are the only two
 * facts the selection is allowed to start from.
 *
 * WHAT IT REFUSES, AND WHY EACH REFUSAL IS ITS OWN.
 *
 *   - more than one source for the round's task: the round cannot say which of them the
 *     preview came from, so it refuses instead of choosing;
 *   - a source that belongs to another project: the anchor and the source disagree, and
 *     a disagreement is not resolved by picking the row that is there;
 *   - a ledger that cannot be read: a failed read is not an absence, and it is not the
 *     same fact as "the preview has not been enqueued yet".
 *
 * THE JOIN IS A LEFT JOIN, AND THAT IS THE POINT.
 *
 * `created_preview_input` has at most one row per source, and a task may have several
 * sources. An INNER JOIN would silently DROP the sources that have no preview yet, so a
 * task with two sources of which only one has a preview would come back as one row and
 * be ACCEPTED — the ambiguity would have been filtered away before anybody looked at it.
 * The LEFT JOIN keeps every source of the task visible, so the count of the sources and
 * the preview that belongs to one of them are read in the same snapshot.
 *
 * This module is read-only and has no side effects: it opens nothing, writes nothing and
 * executes nothing. Importing it runs no round.
 */
import type { DatabaseSync } from "node:sqlite";

/**
 * The two facts that anchor a preview to this round.
 *
 * Both are required. The task job id says WHICH task; the project id says that the source
 * the task prepared belongs to the round's own project. Neither alone is enough, and a
 * caller that cannot name both has no anchor at all.
 */
export interface PreviewAnchor {
  /** The job id of the round's OWN draft task. */
  readonly task_job_id: string;
  /** The project id the round's own task belongs to. */
  readonly project_id: string;
}

/** What the selection found. Every outcome is named; none of them is a guess. */
export type PreviewSelection =
  | {
    /** The preview of the round's own task. */
    readonly status: "selected";
    /** The job id of the preview job. */
    readonly job_id: string;
    /** The prepared source the preview was made from. */
    readonly prepared_source_id: string;
  }
  | {
    /** The preview has not been made yet. The caller may wait. */
    readonly status: "pending";
    /** Why it is still pending. */
    readonly reason: "no_source_yet" | "no_preview_yet";
  }
  | {
    /** The facts are ambiguous or contradictory. The caller must not wait it out. */
    readonly status: "refused";
    /** Which refusal it is. */
    readonly reason: "multiple_sources" | "project_mismatch";
  }
  | {
    /** The ledger could not be read. The caller must not read this as an absence. */
    readonly status: "unreadable";
    /** What the read said. */
    readonly error: string;
  };

/**
 * The one query.
 *
 * It reads the sources of the round's task AND the preview that belongs to each of them,
 * in one snapshot. `ORDER BY` is only there to make the read deterministic: a task with
 * more than one source is refused, so the order never decides anything.
 */
export const PREVIEW_SELECTION_SQL = `
SELECT s.prepared_source_id AS prepared_source_id,
       s.project_id AS project_id,
       p.job_id AS preview_job_id
  FROM created_prepared_source s
  LEFT JOIN created_preview_input p ON p.prepared_source_id = s.prepared_source_id
 WHERE s.job_id = ?
 ORDER BY s.prepared_source_id`;

interface SelectionRow {
  readonly prepared_source_id: string;
  readonly project_id: string;
  readonly preview_job_id: string | null;
}

/**
 * Select the preview of the anchored task.
 *
 * The caller owns the handle: it opens the ledger read-only and closes it. The read
 * itself happens inside ONE deferred transaction, so the number of the task's sources and
 * the preview that belongs to one of them come from the same moment — a task whose second
 * source was written between two reads cannot be half-seen.
 *
 * @param db An open handle. It is only read from.
 * @param anchor The round's own task job id and project id.
 */
export function selectPreviewForTask(db: DatabaseSync, anchor: PreviewAnchor): PreviewSelection {
  let rows: readonly SelectionRow[];
  try {
    db.exec("BEGIN DEFERRED");
    try {
      rows = db.prepare(PREVIEW_SELECTION_SQL).all(anchor.task_job_id) as unknown as readonly SelectionRow[];
      db.exec("COMMIT");
    } catch (error) {
      try { db.exec("ROLLBACK"); } catch { /* the transaction is already gone */ }
      return { status: "unreadable", error: messageOf(error) };
    }
  } catch (error) {
    // The ledger could not even be opened for a read. That is a failed read, not an
    // absence, and the caller is told which one it is.
    return { status: "unreadable", error: messageOf(error) };
  }

  if (rows.length === 0) {
    // The task has not prepared a source yet, so it cannot have produced a preview yet.
    return { status: "pending", reason: "no_source_yet" };
  }
  if (rows.length > 1) {
    // More than one source, and the round cannot say which one the preview came from.
    // The rows are counted, not chosen between.
    return { status: "refused", reason: "multiple_sources" };
  }
  const only = rows[0]!;
  if (only.project_id !== anchor.project_id) {
    // The anchor and the source disagree about the project. The source is not this
    // round's, and refusing is the only answer that does not invent one.
    return { status: "refused", reason: "project_mismatch" };
  }
  if (only.preview_job_id === null || only.preview_job_id === undefined) {
    // The source is this round's and it has no preview yet: the preview worker enqueues
    // on its own cadence, so this is the state the caller waits in.
    return { status: "pending", reason: "no_preview_yet" };
  }
  return {
    status: "selected",
    job_id: only.preview_job_id,
    prepared_source_id: only.prepared_source_id,
  };
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
