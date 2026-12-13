/**
 * NL-011 · the isolated v2 acceptance · the closure-digest cross-check.
 *
 * The prepared acceptance scripts have to send `execution.input_digest` — the digest of the
 * creative input closure — in their task bodies. The Host computes that digest from its own
 * rows (`creativeInputClosure`), and a client cannot ask for it over the API. The client
 * therefore has to rebuild it from what the read routes return, and this script proves
 * that the recipe is the Host's recipe and not a guess:
 *
 *   closure = { intake_id, intake_version, brief_sha256, questions: [ {question_id,
 *              question_version, answer: {answer_id, answer_version} | null} ] }
 *
 * with the questions sorted by ascending question id, and the digest taken with the
 * production `canonicalDigest`.
 *
 * The check is read-only and offline: it reads the isolated ledger copy, rebuilds the
 * closure the way a client would, and compares it with the digest the Host itself recorded
 * on the accepted content decision — the very value the client had to send.
 *
 *   usage: pnpm exec tsx docs/execution/nl-011-queue-recovery/nl011-v2-closure-digest-check.ts <ledger-path>
 */
import { DatabaseSync } from "node:sqlite";
import { canonicalDigest } from "../../../src/host/creative/digest.js";

const ledgerPath = process.argv[2];
if (ledgerPath === undefined) throw new Error("LEDGER_PATH_ARGUMENT_REQUIRED");
const db = new DatabaseSync(ledgerPath, { readOnly: true });

try {
  const head = db.prepare("SELECT intake_id, current_version FROM cp_a0_intake_head").all() as { intake_id: string; current_version: number }[];
  const versions = db.prepare("SELECT intake_id, version, input_digest, content_json FROM cp_a0_intake_version").all() as
    { intake_id: string; version: number; input_digest: string; content_json: string }[];
  const questionHeads = db.prepare("SELECT intake_id, intake_version, question_id, current_question_version FROM cp_a0_question_head").all() as
    { intake_id: string; intake_version: number; question_id: string; current_question_version: number }[];
  const answerHeads = db.prepare("SELECT intake_id, intake_version, question_id, question_version, current_answer_version FROM cp_a0_answer_head").all() as
    { intake_id: string; intake_version: number; question_id: string; question_version: number; current_answer_version: number }[];
  const answerVersions = db.prepare("SELECT intake_id, intake_version, question_id, question_version, answer_id, answer_version FROM cp_a0_answer_version").all() as
    { intake_id: string; intake_version: number; question_id: string; question_version: number; answer_id: string; answer_version: number }[];
  const decisions = db.prepare("SELECT decision_id, intake_id, intake_version, input_digest, choice FROM cp_a0_intake_content_decision").all() as
    { decision_id: string; intake_id: string; intake_version: number; input_digest: string; choice: string }[];

  const rows = [];
  for (const decision of decisions) {
    const version = versions.find((candidate) =>
      candidate.intake_id === decision.intake_id && candidate.version === decision.intake_version);
    if (version === undefined) {
      rows.push({ decision_id: decision.decision_id, verdict: "NO_BRIEF_VERSION" });
      continue;
    }
    const brief = JSON.parse(version.content_json) as unknown;
    const briefDigest = canonicalDigest(brief);
    const questions = questionHeads
      .filter((question) => question.intake_id === decision.intake_id && question.intake_version === decision.intake_version)
      .sort((left, right) => left.question_id < right.question_id ? -1 : left.question_id > right.question_id ? 1 : 0)
      .map((question) => {
        const head = answerHeads.find((candidate) =>
          candidate.intake_id === question.intake_id && candidate.intake_version === question.intake_version &&
          candidate.question_id === question.question_id && candidate.question_version === question.current_question_version);
        const answer = head === undefined ? undefined : answerVersions.find((candidate) =>
          candidate.intake_id === head.intake_id && candidate.intake_version === head.intake_version &&
          candidate.question_id === head.question_id && candidate.question_version === head.question_version &&
          candidate.answer_version === head.current_answer_version);
        return {
          question_id: question.question_id,
          question_version: question.current_question_version,
          answer: answer === undefined ? null : { answer_id: answer.answer_id, answer_version: answer.answer_version },
        };
      });
    const closure = {
      intake_id: decision.intake_id,
      intake_version: decision.intake_version,
      brief_sha256: version.input_digest,
      questions,
    };
    const closureDigest = canonicalDigest(closure);
    rows.push({
      decision_id: decision.decision_id,
      choice: decision.choice,
      intake_version: decision.intake_version,
      brief_digest_matches_the_stored_one: briefDigest === version.input_digest,
      question_count: questions.length,
      recomputed_closure_digest: closureDigest,
      the_digest_the_host_recorded: decision.input_digest,
      match: closureDigest === decision.input_digest,
    });
  }

  console.log(JSON.stringify({
    ledger: ledgerPath,
    intake_heads: head,
    checks: rows,
    every_check_matched: rows.every((row) => row.match === true),
  }, null, 1));
} finally {
  db.close();
}
