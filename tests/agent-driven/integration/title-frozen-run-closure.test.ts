import { describe, expect, it } from "vitest";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { createdProjectFixture } from "./helpers/created-project-fixture.js";
import { ProductSqliteRepository } from "../../../src/host/agent-driven/product-sqlite-repository.js";
import { CreativeService } from "../../../src/host/creative/creative-service.js";
import { creativeInputClosure } from "../../../src/host/creative/creative-closure.js";
import { canonicalDigest } from "../../../src/host/creative/digest.js";
import { createTrustedCallerContext } from "../../../src/host/creative/trusted-context.js";
import {
  titleCandidateChoices,
  titleCandidatePrompt,
  TITLE_CANDIDATE_QUESTION_ID,
} from "../../../src/contracts/title-candidate-contract.js";

/**
 * A confirmed brief and the work that already binds it.
 *
 * The project was created from a brief that the creator had confirmed, so the closure a
 * run binds is settled and the files it produced are on disk. A title write on that
 * brief version has to change none of it: the version is frozen, the closure digest is
 * what `created-task-gate.ts` compares a run against, and the files are what the work
 * already produced.
 *
 * The refusal is checked on the real repository, and the evidence is read back from the
 * disk - not from a value the test kept in memory.
 */
describe("the title of a confirmed brief", () => {
  it("changes neither the closure a run binds nor the files the work produced", async () => {
    const f = await createdProjectFixture();
    try {
      const repo = new ProductSqliteRepository(f.host.revisions);
      const service = new CreativeService({ repository: repo });
      const created = f.app.creation.forProject(f.projectId)!;
      const intakeId = created.request.intake_id;
      const intakeVersion = created.request.intake_version;
      const ui = createTrustedCallerContext({
        principal_id: "owner",
        channel: "trusted_ui",
        source: "trusted_ui",
        session_ref: "title-ui",
      });
      const version = await repo.transaction((tx) =>
        tx.get("intake_version", { intake_id: intakeId, version: intakeVersion }),
      );
      const digestOf = async () =>
        repo.transaction((tx) =>
          canonicalDigest(creativeInputClosure(tx, intakeId, intakeVersion)),
        );

      const before = await digestOf();
      // The digest the work was prepared against.
      expect(before).toBe(created.closure_digest);
      const file = join(f.authorRoot, "film.html");
      const bytes = await readFile(file);
      const commit = f.host.revisions.activeCommit(f.projectId);

      // The brief version was confirmed before the project was created, so its title is
      // fixed: both the preparation and the answer are refused.
      const question = {
        meta: { idempotency_key: "k-title-question", correlation_id: "k-title-question" },
        intake_id: intakeId,
        expected_intake_version: intakeVersion,
        question_id: TITLE_CANDIDATE_QUESTION_ID,
        expected_question_version: 0,
        input_digest: version!.input_digest,
        prompt: titleCandidatePrompt(created.brief),
        kind: "choice" as const,
        choices: titleCandidateChoices(created.brief),
        skip_allowed: true,
      };
      await expect(service.putQuestion(question, ui)).rejects.toMatchObject({
        code: "TARGET_LOCKED",
      });
      await expect(
        service.answerQuestionFromUi(
          {
            meta: { idempotency_key: "k-title-answer", correlation_id: "k-title-answer" },
            intake_id: intakeId,
            expected_intake_version: intakeVersion,
            question_id: TITLE_CANDIDATE_QUESTION_ID,
            question_version: 1,
            input_digest: version!.input_digest,
            expected_answer_version: 0,
            action: "answer_text" as const,
            text: "另一个标题",
            choice_id: null,
            source_message_ref: null,
          },
          ui,
        ),
      ).rejects.toMatchObject({ code: "TARGET_LOCKED" });

      // Nothing moved: the closure a run binds, the commit and the files.
      expect(await digestOf()).toBe(before);
      expect(f.host.revisions.activeCommit(f.projectId)).toEqual(commit);
      expect((await readFile(file)).equals(bytes)).toBe(true);
      // And the title was never written, so the workbench reads it as pending.
      const fact = await service.readTitleFact({ intake_id: intakeId }, ui);
      expect(fact.state).toBe("pending");
      expect(fact.title).toBeNull();
    } finally {
      await f.close();
    }
  }, 120000);
});
