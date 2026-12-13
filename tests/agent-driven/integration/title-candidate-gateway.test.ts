import { describe, expect, it } from "vitest";
import { createServer } from "node:http";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { RevisionStore } from "../../../src/host/projects/revision-store.js";
import { ProductSqliteRepository } from "../../../src/host/agent-driven/product-sqlite-repository.js";
import { CreativeService } from "../../../src/host/creative/creative-service.js";
import { ScopedAgentAuth } from "../../../src/host/agent-driven/scoped-auth.js";
import { AgentHttpRouter } from "../../../src/host/agent-driven/agent-http-router.js";
import { ApplicationDispatcher, creativeHandlers } from "../../../src/host/agent-driven/application-dispatcher.js";
import { canonicalJson } from "../../../src/host/engine/source-digest-v1.js";
import {
  titleCandidateChoices,
  titleCandidatePrompt,
  TITLE_CANDIDATE_QUESTION_ID,
} from "../../../src/contracts/title-candidate-contract.js";
import type { Intake, IntakePut, Question, QuestionAnswer } from "../../../src/contracts/agent-driven-types.js";

/**
 * The title over the real Gateway.
 *
 * The workbench and the agent reach the Host through the same wire, so the question the
 * title asks - "may an ordinary session have this?" - has to be answered on the wire and
 * not only inside the service.
 *
 * Two sessions of the same principal are used on purpose: the driver and the workbench
 * share the principal, so the idempotency key of the workbench is also the driver's to
 * replay. The replay is where a protected write could leak, so it is where the source
 * check has to stand.
 */

const vectors = JSON.parse(readFileSync("docs/agent-driven-v1/cp-a0/contract-vectors.json", "utf8")) as {
  vectors: { id: string; value: unknown }[];
};

function intake(): IntakePut {
  const body = structuredClone(
    vectors.vectors.find((vector) => vector.id === "definition:IntakePut:valid")!.value,
  ) as IntakePut;
  body.intake_id = null;
  body.base_version = 0;
  const style = body.brief.content_brief.style;
  const { style_digest: _, ...preimage } = style;
  style.style_digest = createHash("sha256").update(canonicalJson(preimage)).digest("hex");
  return body;
}

async function fixture(): Promise<{
  driverRequest: (path: string, body?: unknown) => Promise<Response>;
  uiRequest: (path: string, body?: unknown) => Promise<Response>;
  questionCount: () => number;
  close: () => Promise<void>;
}> {
  const store = new RevisionStore();
  const repo = new ProductSqliteRepository(store);
  const service = new CreativeService({ repository: repo });
  let origin = "";
  const auth = new ScopedAgentAuth(() => origin, Date.now);
  const dispatcher = new ApplicationDispatcher(creativeHandlers(service));
  const router = new AgentHttpRouter(auth, () => origin, dispatcher);
  const server = createServer((req, res) => {
    void router.handle(req, res);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  origin = "http://127.0.0.1:" + (server.address() as { port: number }).port;
  const driver = auth.issue({
    principal_id: "local-user",
    channel: "authenticated",
    expires_at: Date.now() + 60000,
  });
  const ui = auth.issue({
    principal_id: "local-user",
    channel: "trusted_ui",
    expires_at: Date.now() + 60000,
  });
  const post = (headers: Record<string, string>) => (path: string, body?: unknown) =>
    fetch(origin + path, {
      method: body === undefined ? "GET" : "POST",
      headers: {
        Origin: origin,
        ...headers,
        ...(body === undefined ? {} : { "Content-Type": "application/json" }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  const close = async () => {
    server.closeAllConnections();
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
    store.close();
  };
  return {
    driverRequest: post({ Authorization: "Bearer " + driver.token }),
    uiRequest: post({
      Cookie: auth.cookieName + "=" + ui.token,
      "X-Narralens-CSRF": ui.csrf!,
    }),
    questionCount: () =>
      Number(
        store.compose((db) =>
          db.prepare("SELECT count(*) AS n FROM cp_a0_question_version").get()?.n,
        ),
      ),
    close,
  };
}

describe("the title over the real Gateway", () => {
  it("refuses an ordinary session that replays the workbench title write", async () => {
    const f = await fixture();
    try {
      const created = await f.driverRequest("/api/agent/v1/intakes", intake());
      expect(created.status).toBe(200);
      const saved = (await created.json()) as Intake;
      const path = `/api/agent/v1/intakes/${saved.intake_id}/questions`;
      const body = {
        meta: { idempotency_key: "k-title-question", correlation_id: "k-title-question" },
        intake_id: saved.intake_id,
        expected_intake_version: saved.version,
        question_id: TITLE_CANDIDATE_QUESTION_ID,
        expected_question_version: 0,
        input_digest: saved.brief_sha256,
        prompt: titleCandidatePrompt(saved.brief),
        kind: "choice",
        choices: titleCandidateChoices(saved.brief),
        skip_allowed: true,
      };

      const prepared = await f.uiRequest(path, body);
      expect(prepared.status).toBe(200);
      const question = (await prepared.json()) as Question;
      expect(question.question_id).toBe(TITLE_CANDIDATE_QUESTION_ID);

      // The workbench may replay its own write.
      const replay = await f.uiRequest(path, body);
      expect(replay.status).toBe(200);
      expect(((await replay.json()) as Question).version).toBe(question.version);
      expect(f.questionCount()).toBe(1);

      // An ordinary session may not replay it: the source is checked before the replay,
      // so the replay never hands the workbench's write to an ordinary session.
      const stolen = await f.driverRequest(path, body);
      expect(stolen.status).toBe(403);
      expect(await stolen.json()).toMatchObject({ code: "ORIGIN_REJECTED" });
      expect(f.questionCount()).toBe(1);
    } finally {
      await f.close();
    }
  }, 30000);

  it("refuses an ordinary session that replays the workbench title answer", async () => {
    const f = await fixture();
    try {
      const created = await f.driverRequest("/api/agent/v1/intakes", intake());
      expect(created.status).toBe(200);
      const saved = (await created.json()) as Intake;
      const questionPath = `/api/agent/v1/intakes/${saved.intake_id}/questions`;
      const prepared = await f.uiRequest(questionPath, {
        meta: { idempotency_key: "k-title-question", correlation_id: "k-title-question" },
        intake_id: saved.intake_id,
        expected_intake_version: saved.version,
        question_id: TITLE_CANDIDATE_QUESTION_ID,
        expected_question_version: 0,
        input_digest: saved.brief_sha256,
        prompt: titleCandidatePrompt(saved.brief),
        kind: "choice",
        choices: titleCandidateChoices(saved.brief),
        skip_allowed: true,
      });
      expect(prepared.status).toBe(200);
      const question = (await prepared.json()) as Question;
      const answerPath = `/api/agent/v1/intakes/${saved.intake_id}/questions/${TITLE_CANDIDATE_QUESTION_ID}/ui-answers`;
      const answer = {
        meta: { idempotency_key: "k-title-answer", correlation_id: "k-title-answer" },
        intake_id: saved.intake_id,
        expected_intake_version: saved.version,
        question_id: TITLE_CANDIDATE_QUESTION_ID,
        question_version: question.version,
        input_digest: question.input_digest,
        expected_answer_version: 0,
        action: "answer_choice",
        text: null,
        choice_id: question.choices[0]!.choice_id,
        source_message_ref: null,
      };

      const answered = await f.uiRequest(answerPath, answer);
      expect(answered.status).toBe(200);
      const written = (await answered.json()) as QuestionAnswer;

      // The workbench may replay its own answer.
      const replay = await f.uiRequest(answerPath, answer);
      expect(replay.status).toBe(200);
      expect(((await replay.json()) as QuestionAnswer).answer_id).toBe(written.answer_id);

      // An ordinary session may not replay it, and it may not answer the title at all.
      const stolen = await f.driverRequest(answerPath, answer);
      expect(stolen.status).toBe(403);
      expect(await stolen.json()).toMatchObject({ code: "ORIGIN_REJECTED" });
      const ordinaryPath = `/api/agent/v1/intakes/${saved.intake_id}/questions/${TITLE_CANDIDATE_QUESTION_ID}/answers`;
      const refused = await f.driverRequest(ordinaryPath, {
        ...answer,
        meta: { idempotency_key: "k-ordinary-answer", correlation_id: "k-ordinary-answer" },
      });
      expect(refused.status).toBe(403);
      expect(await refused.json()).toMatchObject({ code: "ORIGIN_REJECTED" });
      // And the replay is where the creator's own title could leak: the driver repeats
      // the workbench's key on the ordinary answer route.
      const leaked = await f.driverRequest(ordinaryPath, answer);
      expect(leaked.status).toBe(403);
      expect(await leaked.json()).toMatchObject({ code: "ORIGIN_REJECTED" });
    } finally {
      await f.close();
    }
  }, 30000);

  it("leaves an ordinary question's replay alone", async () => {
    const f = await fixture();
    try {
      const created = await f.driverRequest("/api/agent/v1/intakes", intake());
      expect(created.status).toBe(200);
      const saved = (await created.json()) as Intake;
      const path = `/api/agent/v1/intakes/${saved.intake_id}/questions`;
      const body = {
        meta: { idempotency_key: "k-ordinary-question", correlation_id: "k-ordinary-question" },
        intake_id: saved.intake_id,
        expected_intake_version: saved.version,
        question_id: null,
        expected_question_version: 0,
        input_digest: saved.brief_sha256,
        prompt: "还有别的想问的吗？",
        kind: "text",
        choices: [],
        skip_allowed: true,
      };

      const first = await f.driverRequest(path, body);
      expect(first.status).toBe(200);
      const question = (await first.json()) as Question;
      const replay = await f.driverRequest(path, body);
      expect(replay.status).toBe(200);
      expect(((await replay.json()) as Question).question_id).toBe(question.question_id);
      expect(f.questionCount()).toBe(1);
    } finally {
      await f.close();
    }
  }, 30000);
});
