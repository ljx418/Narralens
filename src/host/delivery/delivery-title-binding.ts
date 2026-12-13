/**
 * The title a delivery proves, and the title a delivery keeps.
 *
 * A delivery is made by a Job, and a Job belongs to a Run: the step attempt that
 * produced the delivery names the Job, the Run and the grant that authorized it. So a
 * delivery can be asked for the title of the run it came from, and this module is that
 * question — answered only when durable facts prove which title the creator stated
 * *for that run*.
 *
 * There are two ways a delivery comes to have a title, and they answer two different
 * moments.
 *
 * 1. **The frozen fact.** The title is proved **when the delivery settles**, and it is
 *    written into that delivery's own receipt — the receipt the Job carries, written in
 *    the same transaction as the delivery's terminal state, and read back with a check
 *    that it has not changed. A delivery that was settled with a proved title keeps that
 *    title, because the receipt says so, and because the rows the title was read at are
 *    immutable. This is what keeps a delivery from **losing** its title: the closure of
 *    its brief version may move afterwards — the creator answers another question, or
 *    answers the title question again — and a delivery that was already made is not
 *    asked to prove anything again.
 *
 *    The frozen fact is not only a title. A delivery that settled **without** a title
 *    freezes that fact too, and the receipt says so explicitly: a delivery that proved
 *    no title must not turn into a delivery that has one because the creator answered
 *    the title question later. The receipt therefore carries one of two kinds, and the
 *    shape of the field is the difference between them.
 * 2. **The live chain.** A delivery that was settled before the freeze existed carries
 *    no frozen fact at all. Its title is read the way it was always read: the chain of
 *    durable facts is walked again, and it only holds while the closure of that brief
 *    version is still the closure the run was prepared against. A closure that has moved
 *    is not proved, so such a delivery keeps the title the handoff derives from the
 *    delivery itself.
 *
 * The four states of the field are therefore told apart on purpose, and the difference
 * between them is the whole point:
 *
 * - **absent** — the receipt predates the freeze. Only here is the live chain walked.
 * - **titled** — the delivery froze a title. It is checked against the immutable rows
 *   it names, and against the run the delivery attempt records.
 * - **untitled** — the delivery froze that it proved no title. Nothing is proved, and
 *   the live chain is *not* walked: a fact that says "no title" must not be answered
 *   with a title from a later answer.
 * - **invalid** — the field is there but it is not the shape that was frozen. It is not
 *   a title, and it is not a reason to look for one: a corrupt binding never falls back
 *   to the live heads.
 *
 * The proof chain has three links, and every one of them has to hold:
 *
 * 1. **The Job is a succeeded delivery attempt of an authorized Run.** The step attempt
 *    names the Job, the Run and the grant; the grant names the trusted confirmation that
 *    authorized the Run, on the trusted UI channel, for this very scope. A Job that no
 *    attempt claims, an attempt that never succeeded, or a Run that was never authorized
 *    on the trusted UI proves nothing.
 * 2. **The Run's closure is the closure it was prepared against.** A Run and its plan
 *    store the digest of the creative closure the Run was prepared with. The closure is
 *    located again from the immutable question and answer index — the question versions
 *    and answer versions that existed when the Run was prepared — and the digest of the
 *    located closure is compared with the one the Run was prepared against. The rows the
 *    index holds are immutable and are never rewritten, so the closure of the Run is
 *    still there to be found, long after the heads of that brief version have moved.
 * 3. **The title rows are the creator's own.** The located closure names the exact
 *    question version and answer version; the title authority reads those rows and
 *    refuses anything that is not the creator's own trusted statement about that brief
 *    version.
 *
 * Nothing here reads a head of its own, except on the legacy path, where reading the
 * heads is exactly what "an old delivery proves nothing once the closure moved" means.
 * That is what keeps a historical package from borrowing the latest title.
 *
 * The resolver answers `null` whenever the proof does not hold. A delivery whose title
 * cannot be proven keeps the title the handoff derives from the delivery itself, so a
 * missing proof is a fact about the delivery and never a claim about the creator.
 */

import { TITLE_CANDIDATE_QUESTION_ID } from "../../contracts/title-candidate-contract.js";
import type { ExecutionBinding } from "../../contracts/agent-driven-types.js";
import { creativeInputClosure } from "../creative/creative-closure.js";
import { canonicalDigest } from "../creative/digest.js";
import type {
  AnswerVersionRecord,
  IntakeContentDecisionRecord,
  PlanVersionRecord,
  ProductRepository,
  ProductTransaction,
  QuestionVersionRecord,
  RunRecord,
  StepAttemptRecord,
} from "../creative/product-repository.js";
import { readTitleFactAtVersions } from "../creative/title-authority.js";
import type { CreatorHandoffTitleBinding } from "./creator-handoff.js";

/** The kind of the frozen fact a delivery receipt carries when it proved a title. */
export const DELIVERY_TITLE_BINDING_KIND = "narralens.delivery_title_binding@1";

/** The kind of the frozen fact a delivery receipt carries when it proved no title. */
export const DELIVERY_NO_TITLE_KIND = "narralens.delivery_no_title@1";

/**
 * A title a delivery proved, frozen at its settlement.
 *
 * This is what a delivery's own receipt carries. It names the run the delivery was made
 * from and the digest of the closure that run was bound to, so that a reader can tell
 * that the binding belongs to **this** delivery and to no other, and it names the exact
 * brief, question and answer versions the title was read at, so that the title can be
 * checked against the immutable rows instead of against a head.
 */
export interface DeliveryTitleBindingFact {
  readonly kind: typeof DELIVERY_TITLE_BINDING_KIND;
  /** The title the creator stated. */
  readonly title: string;
  /** How the creator stated it. */
  readonly source: "creator_choice" | "creator_text";
  /** The run the delivery was made from. */
  readonly run_id: string;
  /** The brief version the title belongs to. */
  readonly intake_id: string;
  readonly intake_version: number;
  /** The exact question version the title was read at. */
  readonly question_version: number;
  /** The exact answer version the title was read at. */
  readonly answer_version: number;
  /** The digest of the closure the run was prepared against. */
  readonly input_digest: string;
}

/**
 * Why a delivery froze no title.
 *
 * The reason is kept because the three ways of proving nothing are three different
 * facts about the delivery: the run's closure carried no title question at all, its
 * title question was never answered, its answer was not a confirmed title of the
 * creator's own, or the closure of the run could not be located at all.
 */
export type DeliveryNoTitleReason =
  | "no_title_question"
  | "title_unanswered"
  | "title_not_confirmed"
  | "closure_unreadable";

/**
 * A delivery that proved no title, frozen at its settlement.
 *
 * This is the negative freeze. It says that the delivery's own run, at the moment the
 * delivery settled, proved no title — and it says it about *that* run and *that*
 * closure, so that a later answer of the title question cannot be read back into this
 * delivery.
 */
export interface DeliveryNoTitleFact {
  readonly kind: typeof DELIVERY_NO_TITLE_KIND;
  /** The run the delivery was made from. */
  readonly run_id: string;
  /** The brief version the run's decision named. */
  readonly intake_id: string;
  readonly intake_version: number;
  /** The digest of the closure the run was prepared against. */
  readonly input_digest: string;
  /** Why no title was proved. */
  readonly reason: DeliveryNoTitleReason;
}

/** The frozen fact a delivery's receipt carries: a title, or the proof that there is none. */
export type DeliveryTitleFact = DeliveryTitleBindingFact | DeliveryNoTitleFact;

/**
 * A title that a chain of facts proved, with the closure it was proved against.
 *
 * The digest travels with the title because it is what ties the title to a run: the
 * frozen fact carries it, and a reader compares it with the delivery attempt's own
 * input digest.
 */
export interface ProvenDeliveryTitle {
  readonly binding: CreatorHandoffTitleBinding;
  /** The digest of the closure the run was prepared against. */
  readonly input_digest: string;
}

/** The step of the fixed plan that produces the delivery. */
const DELIVERY_STEP_ID = "delivery";

/**
 * How many closures the locator is willing to try.
 *
 * The closure of a brief version is a combination of the question versions and answer
 * versions that existed when the run was prepared, so locating it means trying the
 * combinations the immutable index holds. The bound keeps that search a bounded read:
 * past it, no closure is located, and a delivery that proves nothing keeps the title it
 * derives from itself.
 */
const MAX_LOCATED_CLOSURES = 4096;

/**
 * The four states of the frozen field, as they are read out of a receipt.
 *
 * They are told apart because the difference between them decides whether the live
 * chain may be walked at all.
 */
export type DeliveryTitleReceiptState =
  | { readonly state: "absent" }
  | { readonly state: "titled"; readonly fact: DeliveryTitleBindingFact }
  | { readonly state: "untitled"; readonly fact: DeliveryNoTitleFact }
  | { readonly state: "invalid" };

/**
 * Reads the frozen fact out of a delivery receipt.
 *
 * The receipt is written by the Host, but it is still read strictly: the field has to
 * be exactly the shape that was frozen, with exactly the keys that were frozen. A field
 * that cannot be read is **invalid**, not absent — an absent field is what an old
 * receipt has, and only an old receipt may fall back to the live chain.
 */
export function readDeliveryTitleFact(receipt: unknown): DeliveryTitleReceiptState {
  if (receipt === null || typeof receipt !== "object" || Array.isArray(receipt)) {
    return { state: "absent" };
  }
  const value = (receipt as { readonly title_binding?: unknown }).title_binding;
  if (value === undefined) return { state: "absent" };
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    return { state: "invalid" };
  }
  const fact = value as Record<string, unknown>;
  if (fact.kind === DELIVERY_TITLE_BINDING_KIND) {
    const titled = readTitledFact(fact);
    return titled === null ? { state: "invalid" } : { state: "titled", fact: titled };
  }
  if (fact.kind === DELIVERY_NO_TITLE_KIND) {
    const untitled = readUntitledFact(fact);
    return untitled === null ? { state: "invalid" } : { state: "untitled", fact: untitled };
  }
  return { state: "invalid" };
}

/** The titled fact, read strictly. */
function readTitledFact(fact: Record<string, unknown>): DeliveryTitleBindingFact | null {
  const expected = [
    "answer_version",
    "input_digest",
    "intake_id",
    "intake_version",
    "kind",
    "question_version",
    "run_id",
    "source",
    "title",
  ];
  if (!hasExactKeys(fact, expected)) return null;
  if (typeof fact.title !== "string" || fact.title.trim().length === 0) return null;
  if (fact.source !== "creator_choice" && fact.source !== "creator_text") return null;
  if (typeof fact.run_id !== "string" || fact.run_id.length === 0) return null;
  if (typeof fact.intake_id !== "string" || fact.intake_id.length === 0) return null;
  for (const version of [fact.intake_version, fact.question_version, fact.answer_version]) {
    if (typeof version !== "number" || !Number.isSafeInteger(version) || version < 1) return null;
  }
  if (typeof fact.input_digest !== "string" || !/^[a-f0-9]{64}$/.test(fact.input_digest)) return null;
  return fact as unknown as DeliveryTitleBindingFact;
}

/** The untitled fact, read strictly. */
function readUntitledFact(fact: Record<string, unknown>): DeliveryNoTitleFact | null {
  const expected = [
    "input_digest",
    "intake_id",
    "intake_version",
    "kind",
    "reason",
    "run_id",
  ];
  if (!hasExactKeys(fact, expected)) return null;
  if (typeof fact.run_id !== "string" || fact.run_id.length === 0) return null;
  if (typeof fact.intake_id !== "string" || fact.intake_id.length === 0) return null;
  if (typeof fact.intake_version !== "number" || !Number.isSafeInteger(fact.intake_version) || fact.intake_version < 1) {
    return null;
  }
  if (typeof fact.input_digest !== "string" || !/^[a-f0-9]{64}$/.test(fact.input_digest)) return null;
  if (!isNoTitleReason(fact.reason)) return null;
  return fact as unknown as DeliveryNoTitleFact;
}

function isNoTitleReason(value: unknown): value is DeliveryNoTitleReason {
  return (
    value === "no_title_question" ||
    value === "title_unanswered" ||
    value === "title_not_confirmed" ||
    value === "closure_unreadable"
  );
}

/** Whether a record has exactly these keys — no more, no fewer. */
function hasExactKeys(fact: Record<string, unknown>, expected: readonly string[]): boolean {
  const keys = Object.keys(fact).sort();
  return keys.length === expected.length && keys.every((key, index) => key === expected[index]);
}

/**
 * The frozen fact of a delivery, decided at its settlement.
 *
 * This is the settlement-side question: it is asked when the delivery settles, and the
 * answer is frozen into the delivery's own receipt. The run is named by the execution
 * the delivery was made under — the same binding the step attempt of that delivery
 * records — so the chain is walked from the execution itself.
 *
 * It answers with a title or with the proof that there is none. It answers with `null`
 * only when the delivery's own run cannot be established at all: a delivery whose run
 * proves nothing is not a delivery that proved no title, and it must not be frozen as
 * one.
 */
export function deliveryTitleFactForExecution(
  tx: ProductTransaction,
  projectId: string,
  execution: ExecutionBinding,
): DeliveryTitleFact | null {
  const chain = runChainInTx(tx, projectId, {
    run_id: execution.run_id,
    plan_version: execution.plan_version,
    run_scope_digest: execution.run_scope_digest,
    grant_id: execution.authorization_id,
    input_digest: execution.input_digest,
  });
  if (chain === null) return null;

  // The closure of the run, located again from the immutable index. The heads of that
  // brief version may have moved — a question may have been added while the delivery
  // was rendering — but the versions the run was prepared against are still there, and
  // the digest is what says so.
  const located = locateRunClosure(
    tx,
    chain.decision.intake_id,
    chain.decision.intake_version,
    chain.plan.input_digest,
    chain.run.created_at,
  );
  if (located === null) return noTitleFact(chain, "closure_unreadable");

  const title = located.questions.find((question) => question.question_id === TITLE_CANDIDATE_QUESTION_ID);
  if (title === undefined) return noTitleFact(chain, "no_title_question");
  if (title.answer === null) return noTitleFact(chain, "title_unanswered");

  // The rows themselves: the title authority applies the creator's own rules to the
  // exact versions the located closure names, and reads no head of its own.
  let fact: ReturnType<typeof readTitleFactAtVersions>;
  try {
    fact = readTitleFactAtVersions(
      tx,
      located.intake_id,
      located.intake_version,
      title.question_version,
      title.answer.answer_version,
    );
  } catch {
    return noTitleFact(chain, "title_not_confirmed");
  }
  if (fact.state !== "confirmed" || fact.title === null || fact.source === null) {
    return noTitleFact(chain, "title_not_confirmed");
  }

  return {
    kind: DELIVERY_TITLE_BINDING_KIND,
    title: fact.title,
    source: fact.source,
    run_id: chain.run.run_id,
    intake_id: located.intake_id,
    intake_version: located.intake_version,
    question_version: title.question_version,
    answer_version: title.answer.answer_version,
    input_digest: chain.plan.input_digest,
  };
}

/** The frozen proof that this delivery proved no title. */
function noTitleFact(chain: RunChain, reason: DeliveryNoTitleReason): DeliveryNoTitleFact {
  return {
    kind: DELIVERY_NO_TITLE_KIND,
    run_id: chain.run.run_id,
    intake_id: chain.decision.intake_id,
    intake_version: chain.decision.intake_version,
    input_digest: chain.plan.input_digest,
    reason,
  };
}

/**
 * Reads the title that a delivery's own run proves.
 *
 * The read is one transaction, so the chain is read from a single view of the store. A
 * failure anywhere in it is not a title: the delivery keeps the title it derives from
 * its own manifest.
 *
 * The receipt of the delivery, when it is given, is the **first** thing that is
 * consulted, and its shape decides what may be read at all:
 *
 * - a receipt that froze a title keeps it, and the chain is not walked again;
 * - a receipt that froze no title proves no title, and the chain is not walked again;
 * - a receipt whose frozen field is malformed proves nothing, and the chain is not
 *   walked again — a corrupt binding is never a reason to prove a title from the heads;
 * - a receipt with no frozen field at all is an old receipt, and it is read the way it
 *   was always read: by the chain.
 */
export async function resolveDeliveryTitleBinding(
  repository: ProductRepository,
  projectId: string,
  jobId: string,
  receipt?: unknown | null,
): Promise<CreatorHandoffTitleBinding | null> {
  try {
    return await repository.transaction((tx) => titleBindingInTx(tx, projectId, jobId, receipt));
  } catch {
    // A fact that cannot be read is not a fact about the delivery. The delivery keeps
    // the title the handoff derives from the delivery itself, and the note says the
    // title was derived rather than claiming one that was never proven.
    return null;
  }
}

/**
 * The title of a delivery, in one transaction.
 *
 * The frozen fact and the live chain are two answers to the same question, and they are
 * never mixed: a delivery that froze a fact is described by that fact, and a delivery
 * that did not is described by the chain or by nothing.
 */
function titleBindingInTx(
  tx: ProductTransaction,
  projectId: string,
  jobId: string,
  receipt: unknown | null | undefined,
): CreatorHandoffTitleBinding | null {
  const frozen = readDeliveryTitleFact(receipt ?? null);
  if (frozen.state === "titled") return frozenTitleInTx(tx, projectId, jobId, frozen.fact);
  // A delivery that froze that it has no title, and a frozen field that cannot be read
  // at all, both prove nothing — and neither of them is a reason to walk the live
  // chain and find a title there.
  if (frozen.state === "untitled" || frozen.state === "invalid") return null;

  const attempt = deliveryAttemptOfJob(tx, projectId, jobId);
  if (attempt === null) return null;
  const proved = titleProvedInTx(tx, projectId, {
    run_id: attempt.run_id,
    plan_version: attempt.plan_version,
    run_scope_digest: attempt.run_scope_digest,
    grant_id: attempt.grant_id,
    input_digest: attempt.input_digest,
  });
  return proved?.binding ?? null;
}

/**
 * The title a frozen binding names, checked against the rows it names.
 *
 * The binding has to belong to this delivery: the run it names and the closure digest
 * it names are both the ones the delivery attempt records, the brief it names is the
 * one the run's definition decision named, and the title it names is the title the
 * creator's own rows hold at those exact versions. A binding that fails any of those is
 * not this delivery's title.
 */
function frozenTitleInTx(
  tx: ProductTransaction,
  projectId: string,
  jobId: string,
  fact: DeliveryTitleBindingFact,
): CreatorHandoffTitleBinding | null {
  const attempt = deliveryAttemptOfJob(tx, projectId, jobId);
  if (attempt === null) return null;
  if (fact.run_id !== attempt.run_id) return null;
  if (fact.input_digest !== attempt.input_digest) return null;

  // The brief of the binding is the brief the run was prepared against: the definition
  // gate of the run names the content decision, and the decision names the brief
  // version. Both rows are immutable, so this is a comparison and not a lookup of a
  // head.
  const run = tx.get("run", { project_id: projectId, run_id: attempt.run_id });
  if (run === null) return null;
  const gate = run.checkpoint_json.gates.find((entry) => entry.kind === "definition");
  if (gate === undefined || gate.decision_id === null) return null;
  const decision = tx.get("intake_content_decision", { decision_id: gate.decision_id });
  if (decision === null) return null;
  if (decision.intake_id !== fact.intake_id) return null;
  if (decision.intake_version !== fact.intake_version) return null;

  // The title is checked against the rows it names. Those rows are immutable, so this
  // is not a recomputation over heads: it is the proof that the frozen title is the
  // creator's own statement about that brief version.
  const read = readTitleFactAtVersions(
    tx,
    fact.intake_id,
    fact.intake_version,
    fact.question_version,
    fact.answer_version,
  );
  if (read.state !== "confirmed") return null;
  if (read.title === null || read.title !== fact.title) return null;
  if (read.source === null || read.source !== fact.source) return null;
  return {
    title: fact.title,
    source: fact.source,
    run_id: fact.run_id,
    intake_id: fact.intake_id,
    intake_version: fact.intake_version,
    question_version: fact.question_version,
    answer_version: fact.answer_version,
  };
}

/**
 * The chain of facts that a Run was authorized and prepared against.
 *
 * Every link has to hold; the first one that does not ends the chain, and a chain that
 * ended proves nothing.
 */
interface RunChain {
  readonly run: RunRecord;
  readonly plan: PlanVersionRecord;
  readonly decision: IntakeContentDecisionRecord;
}

/** The chain of facts that made a Run authorized, over one transaction. */
function runChainInTx(
  tx: ProductTransaction,
  projectId: string,
  proof: {
    readonly run_id: string;
    readonly plan_version: 1;
    readonly run_scope_digest: string;
    readonly grant_id: string;
    readonly input_digest: string;
  },
): RunChain | null {
  const attempt = proof;
  const run = tx.get("run", { project_id: projectId, run_id: attempt.run_id });
  if (run === null || run.run_scope_digest !== attempt.run_scope_digest) return null;

  const plan = tx.get("plan_version", {
    project_id: projectId,
    run_id: attempt.run_id,
    plan_version: attempt.plan_version,
  });
  if (plan === null || plan.run_scope_digest !== run.run_scope_digest) return null;
  // The attempt was made against this plan's input. An attempt that names another input
  // is not this Run's delivery, and it proves nothing about a title.
  if (attempt.input_digest !== plan.input_digest) return null;

  // The Run was authorized: the attempt's grant is active, it belongs to this scope,
  // and it names a trusted confirmation of this very run scope, made by the actor the
  // grant was issued to.
  const grant = tx.get("execution_grant", {
    project_id: projectId,
    run_id: attempt.run_id,
    grant_id: attempt.grant_id,
  });
  if (grant === null || grant.state !== "active") return null;
  if (grant.run_scope_digest !== run.run_scope_digest) return null;
  const confirmation = tx.get("trusted_confirmation", {
    project_id: projectId,
    run_id: attempt.run_id,
    confirmation_id: grant.confirmation_id,
  });
  if (confirmation === null) return null;
  if (confirmation.channel !== "trusted_ui" || confirmation.purpose !== "run.authorize") return null;
  if (confirmation.authenticated_actor !== grant.principal_id) return null;
  if (confirmation.action_digest !== run.run_scope_digest) return null;
  if (confirmation.input_digest !== plan.input_digest) return null;

  // The definition gate of the Run is the content decision the Run was prepared with.
  const gate = run.checkpoint_json.gates.find((entry) => entry.kind === "definition");
  if (gate === undefined || gate.state !== "accepted" || gate.decision_id === null) return null;
  if (gate.input_digest !== plan.input_digest) return null;
  const decision = tx.get("intake_content_decision", { decision_id: gate.decision_id });
  if (decision === null || decision.choice !== "accept_content") return null;
  if (decision.input_digest !== plan.input_digest) return null;

  return { run, plan, decision };
}

/**
 * The title the run of a delivery proves, over the heads of its brief version.
 *
 * This is the **legacy** proof: it recomputes the closure of that exact brief version
 * from the stored rows and compares the digest, so it only holds while the closure is
 * still the closure the run was prepared against. It is what an old delivery — one that
 * settled before the freeze existed — is read by, and it is deliberately not the way a
 * settled delivery is read.
 */
function titleProvedInTx(
  tx: ProductTransaction,
  projectId: string,
  proof: {
    readonly run_id: string;
    readonly plan_version: 1;
    readonly run_scope_digest: string;
    readonly grant_id: string;
    readonly input_digest: string;
  },
): ProvenDeliveryTitle | null {
  const chain = runChainInTx(tx, projectId, proof);
  if (chain === null) return null;

  // The closure, recomputed from the stored rows of that exact brief version. Its digest
  // is the digest the Run and its plan were prepared with, so a match proves that the
  // question and answer versions the Run was bound to are still the current rows of that
  // brief version. A mismatch means the closure moved, and there is no proof.
  const closure = creativeInputClosure(tx, chain.decision.intake_id, chain.decision.intake_version);
  if (canonicalDigest(closure) !== chain.plan.input_digest) return null;

  const title = closure.questions.find(
    (question) => question.question_id === TITLE_CANDIDATE_QUESTION_ID,
  );
  if (title === undefined || title.answer === null) return null;

  // The rows themselves: the title authority applies the creator's own rules to the
  // exact versions the closure names, and reads no head of its own.
  const fact = readTitleFactAtVersions(
    tx,
    chain.decision.intake_id,
    chain.decision.intake_version,
    title.question_version,
    title.answer.answer_version,
  );
  if (fact.state !== "confirmed" || fact.title === null || fact.source === null) return null;

  return {
    binding: {
      title: fact.title,
      source: fact.source,
      run_id: chain.run.run_id,
      intake_id: chain.decision.intake_id,
      intake_version: chain.decision.intake_version,
      question_version: title.question_version,
      answer_version: title.answer.answer_version,
    },
    input_digest: chain.plan.input_digest,
  };
}

/* -------------------------------------------------------------------------------------- */
/* The closure of a run, located again from the immutable index                             */
/* -------------------------------------------------------------------------------------- */

/** One question of a located closure, with the answer it had. */
export interface LocatedClosureQuestion {
  readonly question_id: string;
  readonly question_version: number;
  readonly answer: { readonly answer_id: string; readonly answer_version: number } | null;
}

/** A closure, located again from the immutable index. */
export interface LocatedClosure {
  readonly intake_id: string;
  readonly intake_version: number;
  readonly brief_sha256: string;
  readonly questions: readonly LocatedClosureQuestion[];
}

/**
 * The closure a Run was prepared against, located again from the immutable index.
 *
 * The Run froze its closure as a digest — the digest of the closure of that brief
 * version, over the question heads and answer heads that were current when the Run was
 * prepared. That digest is the authority: it says exactly which question versions and
 * answer versions the Run was bound to.
 *
 * The heads themselves have moved since, and they are the only place the *current* state
 * of a brief version is written down. So the closure is located the other way round: the
 * immutable `question_version` and `answer_version` rows still hold every version that
 * ever existed, and the closure is the combination of them whose digest is the one the
 * Run was prepared with. The digest is the check — a combination that does not hash to
 * it is not the closure, however plausible it looks.
 *
 * `notAfter` is when the Run was created. Every row that existed before that is a
 * candidate, and every row that came later is not: the closure of the Run was computed
 * before the Run was written, so a question or an answer that was created afterwards
 * was not in it. The bound only ever removes rows that cannot have been in the closure,
 * and the digest still decides. When the bound finds nothing, the search is tried once
 * more without it, so a clock that disagrees with the rows costs nothing but time.
 */
export function locateRunClosure(
  tx: ProductTransaction,
  intakeId: string,
  intakeVersion: number,
  inputDigest: string,
  notAfter: string | null,
): LocatedClosure | null {
  const version = tx.get("intake_version", { intake_id: intakeId, version: intakeVersion });
  if (version === null) return null;
  const briefSha = version.input_digest;

  const bounded = closureChoices(tx, intakeId, intakeVersion, notAfter, false);
  if (withinBound(bounded)) {
    const found = searchClosure(intakeId, intakeVersion, briefSha, inputDigest, bounded);
    if (found !== null) return found;
  }
  const unbounded = closureChoices(tx, intakeId, intakeVersion, null, true);
  if (!withinBound(unbounded)) return null;
  return searchClosure(intakeId, intakeVersion, briefSha, inputDigest, unbounded);
}

/**
 * The combinations the immutable index holds, one list per question of the brief version.
 *
 * A `null` in a list means the question was not part of the closure at all: it did not
 * exist yet when the Run was prepared.
 */
function closureChoices(
  tx: ProductTransaction,
  intakeId: string,
  intakeVersion: number,
  notAfter: string | null,
  allowAbsent: boolean,
): readonly (readonly (LocatedClosureQuestion | null)[])[] {
  const rows = tx.list("question_version", { intake_id: intakeId, intake_version: intakeVersion });
  const grouped = new Map<string, QuestionVersionRecord[]>();
  for (const row of rows) {
    const list = grouped.get(row.question_id);
    if (list === undefined) grouped.set(row.question_id, [row]);
    else list.push(row);
  }
  const ids = [...grouped.keys()].sort();
  const choices: (LocatedClosureQuestion | null)[][] = [];
  for (const id of ids) {
    const versions = (grouped.get(id)!).slice().sort((left, right) => left.question_version - right.question_version);
    const options: (LocatedClosureQuestion | null)[] = [];
    let existed = false;
    for (const version of versions) {
      if (notAfter !== null && !atOrBefore(version.created_at, notAfter)) continue;
      existed = true;
      options.push({ question_id: id, question_version: version.question_version, answer: null });
      const answers = answerVersionsOf(tx, intakeId, intakeVersion, id, version.question_version);
      for (const answer of answers) {
        if (notAfter !== null && !atOrBefore(answer.recorded_at, notAfter)) continue;
        options.push({
          question_id: id,
          question_version: version.question_version,
          answer: { answer_id: answer.answer_id, answer_version: answer.answer_version },
        });
      }
    }
    if (!existed) {
      // The question was created after the Run was prepared: it is not in the closure.
      choices.push([null]);
      continue;
    }
    // Without a bound, a question may also have been added after the Run was prepared,
    // so the question being absent from the closure stays a possibility.
    if (allowAbsent) options.push(null);
    choices.push(options);
  }
  return choices;
}

/** The answers of one question version, oldest first. */
function answerVersionsOf(
  tx: ProductTransaction,
  intakeId: string,
  intakeVersion: number,
  questionId: string,
  questionVersion: number,
): AnswerVersionRecord[] {
  return tx
    .list("answer_version", {
      intake_id: intakeId,
      intake_version: intakeVersion,
      question_id: questionId,
      question_version: questionVersion,
    })
    .slice()
    .sort((left, right) => left.answer_version - right.answer_version);
}

/** Whether the number of combinations is within the bound of the search. */
function withinBound(choices: readonly (readonly (LocatedClosureQuestion | null)[])[]): boolean {
  let total = 1;
  for (const list of choices) {
    total *= list.length;
    if (total > MAX_LOCATED_CLOSURES) return false;
  }
  return true;
}

/**
 * The combination whose closure hashes to the digest the Run was prepared with.
 *
 * The closure is built exactly as the production closure is built — the same keys, the
 * same order, the same shape — because the digest is over that document and not over
 * the idea of it.
 */
function searchClosure(
  intakeId: string,
  intakeVersion: number,
  briefSha: string,
  inputDigest: string,
  choices: readonly (readonly (LocatedClosureQuestion | null)[])[],
): LocatedClosure | null {
  const picked: (LocatedClosureQuestion | null)[] = [];
  const walk = (index: number): LocatedClosure | null => {
    if (index === choices.length) {
      const questions = picked.filter((question): question is LocatedClosureQuestion => question !== null);
      const closure = {
        intake_id: intakeId,
        intake_version: intakeVersion,
        brief_sha256: briefSha,
        questions,
      };
      if (canonicalDigest(closure) !== inputDigest) return null;
      return closure;
    }
    for (const option of choices[index]!) {
      picked.push(option);
      const found = walk(index + 1);
      if (found !== null) return found;
      picked.pop();
    }
    return null;
  };
  return walk(0);
}

/** Whether a row was written no later than a moment. */
function atOrBefore(stamp: string, limit: string): boolean {
  const left = Date.parse(stamp);
  const right = Date.parse(limit);
  if (!Number.isFinite(left) || !Number.isFinite(right)) return true;
  return left <= right;
}

/**
 * The succeeded delivery attempt of a Job, if the Job is one.
 *
 * The attempt is the durable link between a Job and a Run, so it is the only place the
 * delivery's own run can be found. Two attempts of two different Runs claiming the same
 * Job are not a proof of anything, so they are refused rather than picked from.
 */
function deliveryAttemptOfJob(
  tx: ProductTransaction,
  projectId: string,
  jobId: string,
): StepAttemptRecord | null {
  const found: StepAttemptRecord[] = [];
  for (const run of tx.list("run", { project_id: projectId })) {
    for (const attempt of tx.list("step_attempt", { project_id: projectId, run_id: run.run_id })) {
      if (attempt.job_id !== jobId) continue;
      if (attempt.step_id !== DELIVERY_STEP_ID) continue;
      if (attempt.state !== "succeeded") continue;
      found.push(attempt);
    }
  }
  if (found.length === 0) return null;
  const runIds = new Set(found.map((attempt) => attempt.run_id));
  if (runIds.size !== 1) return null;
  // The latest attempt of that Run: a retry leaves the earlier attempt behind, and the
  // later one is the delivery that was actually made.
  return found.reduce((latest, attempt) => (attempt.attempt > latest.attempt ? attempt : latest));
}
