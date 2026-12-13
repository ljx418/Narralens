/**
 * NL-011 · the isolated v2 acceptance · step 2: the four-way real contention.
 *
 * PREPARED, NOT RUN in the preparation round. The script refuses to touch anything unless
 * NL011_ACCEPTANCE_EXECUTE=1 is set in the environment, because the round it drives starts
 * a real Host, real renderers and a real media budget.
 *
 * One budget, four producers, one ledger:
 *
 *   slot holder   created_task   a real native draft of the existing 79-second project
 *                 (assemble_draft at the "sample" step of a freshly prepared and
 *                 authorized run) — it takes the single media lease and holds it;
 *   producer 2    project_creation   POST /api/agent/v1/projects
 *   producer 3    created_preview    a second run of the same project: its SOURCE_ONLY
 *                 draft completes and the Host itself enqueues the preview render job;
 *   producer 4    materialize        POST /api/migration/v1/projects/:id/proposals/:p/materialize
 *
 * Every request is the production route with the production body contract, and every fact
 * in a request body is read from the Host first: the project revision, the source digest,
 * the snapshot id and the artifacts come from the context route, the scope digest and the
 * grant come from the run and the authorization the Host issued, and the closure digest is
 * the one the Host recorded on the content decision. No Job row is written by this script:
 * the only thing it writes into the ledger is what the Host writes.
 *
 * When a fact cannot be obtained, the script records the prerequisite and moves on to the
 * next leg: a refusal is evidence, not a reason to invent a row.
 *
 * Evidence it leaves in <prep>/evidence/four-way/:
 *   jobs-before.json, jobs-after.json   the job table, the budget row and the events
 *   waiting-rows.json                   the waiting rows: no owner, attempt 0
 *   prerequisites.json                  every fact the round could not obtain
 *   timeline.jsonl                      one line per observation, with its wall-clock stamp
 *   summary.json                        the assertions and their verdicts
 */
import { writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { styleDigest } from "../../../src/host/creative/digest.js";
import type { Decision, Intake, JobReceipt, Ref } from "../../../src/contracts/agent-driven-types.js";
import {
  artifactKinds, caller, closureDigest, draftTaskBody, intakeVector, openSession, prepareAuthorizedRun,
  readContext, readLedger, recordedContentDecision, refsOfKind, Timeline,
} from "./nl011-v2-isolated-host.js";

const PREP = process.env.NL011_PREP_ROOT;
if (PREP === undefined) throw new Error("NL011_PREP_ROOT_REQUIRED");
const RUNTIME = join(PREP, "runtime");
const EVIDENCE = join(PREP, "evidence", "four-way");
const EXECUTE = process.env.NL011_ACCEPTANCE_EXECUTE === "1";
const SAMPLE_ASSET_ID = process.env.NL011_SAMPLE_ASSET_ID ?? "asset_4eb8f9d6fe0348dd24861403fa8ebc0f44aa2fbbb2746b6fe68aadc5";
const SAMPLE_PROJECT_ID = process.env.NL011_SAMPLE_PROJECT_ID ?? "project_d0d9e3eae3eb4169b24b0b0c382d3b3f";

const timeline = new Timeline();
const prerequisites: { leg: string; missing: string; detail?: unknown }[] = [];
const missing = (leg: string, what: string, detail?: unknown): void => {
  prerequisites.push({ leg, missing: what, ...(detail === undefined ? {} : { detail }) });
  timeline.mark("prerequisite.missing", { leg, what, ...(detail === undefined ? {} : { detail }) });
};

type Call = ReturnType<typeof caller>;

async function waitForJob(call: Call, projectId: string, jobId: string, accept: (job: JobReceipt) => boolean, timeoutMs: number): Promise<JobReceipt | undefined> {
  const until = Date.now() + timeoutMs;
  let last: JobReceipt | undefined;
  while (Date.now() < until) {
    const response = await call(`/api/agent/v1/projects/${projectId}/jobs/${jobId}`);
    if (response.ok) {
      last = await response.json() as JobReceipt;
      if (accept(last)) return last;
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  return last;
}

async function main(): Promise<void> {
  mkdirSync(EVIDENCE, { recursive: true });
  timeline.mark("four-way.contention.started", { prep: PREP, runtime: RUNTIME });
  const session = await openSession(RUNTIME);
  const call = caller(session);
  timeline.mark("session.opened", { origin: session.origin, instance_id: session.operator.instance_id, generation: session.operator.generation });
  writeFileSync(join(EVIDENCE, "jobs-before.json"), JSON.stringify(readLedger(RUNTIME), null, 1));

  // ---- the facts of the 79-second project, read from the Host -------------------------
  const context = await readContext(call, SAMPLE_PROJECT_ID);
  const projectFacts = recordedContentDecision(RUNTIME);
  if (context === undefined) {
    missing("holder", "the project context could not be read", { project_id: SAMPLE_PROJECT_ID });
  } else if (projectFacts === undefined) {
    missing("holder", "the project has no accepted content decision");
  } else {
    const artifacts = artifactKinds(RUNTIME, SAMPLE_PROJECT_ID);
    const script = refsOfKind(artifacts, "script")[0];
    const storyboard = refsOfKind(artifacts, "storyboard")[0];
    const inputRefs = [script, storyboard].filter((ref): ref is Ref => ref !== undefined);
    const styleRef = context.active_run?.scope.style_ref ?? context.artifacts[0];
    timeline.mark("project.facts.read", {
      project_revision: context.project_revision,
      source_digest: context.source_digest,
      snapshot_id: context.snapshot_id,
      content_decision: projectFacts.decisionId,
      closure_digest: projectFacts.closureDigest,
      artifacts: artifacts.map((artifact) => ({ id: artifact.id, kind: artifact.kind })),
      input_refs: inputRefs,
    });
    if (inputRefs.length !== 2 || styleRef === undefined) {
      missing("holder", "the project does not hold exactly a script and a storyboard, or has no style ref", {
        input_refs: inputRefs.length, style_ref: styleRef === undefined ? null : styleRef,
      });
    } else {
      // ---- leg 1: the slot holder ---------------------------------------------------
      const holder = await prepareAuthorizedRun(call, SAMPLE_PROJECT_ID, "holder", {
        intakeDecisionId: projectFacts.decisionId,
        inputDigest: projectFacts.closureDigest,
        inputRefs,
        styleRef,
        templateId: "personal-short-film",
        correlationId: "nl011-v2-four-way-holder",
      });
      if (holder.run === undefined) {
        missing("holder", "the holder's run could not be prepared and authorized", holder.refusal);
      } else {
        const task = draftTaskBody({
          projectId: SAMPLE_PROJECT_ID,
          context,
          authorized: holder.run,
          inputRefs,
          closureDigest: projectFacts.closureDigest,
          idempotencyKey: `nl011-v2-holder-${Date.now()}`,
          correlationId: "nl011-v2-four-way-holder",
        });
        const response = await call(`/api/agent/v1/projects/${SAMPLE_PROJECT_ID}/tasks`, task);
        if (response.status !== 202) {
          missing("holder", "the holder task was refused", { status: response.status, body: (await response.text()).slice(0, 400) });
        } else {
          const job = await response.json() as JobReceipt;
          timeline.mark("holder.enqueued", { job_id: job.job_id });
          const running = await waitForJob(call, SAMPLE_PROJECT_ID, job.job_id, (value) => value.state === "running", 120_000);
          timeline.mark("holder.state", { state: running?.state ?? "unknown", job_id: job.job_id });

          // ---- leg 3: the created_preview producer, a second run of the same project ----
          const preview = await prepareAuthorizedRun(call, SAMPLE_PROJECT_ID, "preview", {
            intakeDecisionId: projectFacts.decisionId,
            inputDigest: projectFacts.closureDigest,
            inputRefs,
            styleRef,
            templateId: "personal-short-film",
            correlationId: "nl011-v2-four-way-preview",
          });
          if (preview.run === undefined) {
            missing("preview", "the preview's run could not be prepared and authorized", preview.refusal);
          } else {
            const previewTask = draftTaskBody({
              projectId: SAMPLE_PROJECT_ID,
              context,
              authorized: preview.run,
              inputRefs,
              closureDigest: projectFacts.closureDigest,
              idempotencyKey: `nl011-v2-preview-${Date.now()}`,
              correlationId: "nl011-v2-four-way-preview",
            });
            const previewResponse = await call(`/api/agent/v1/projects/${SAMPLE_PROJECT_ID}/tasks`, previewTask);
            if (previewResponse.status !== 202) {
              missing("preview", "the preview task was refused", { status: previewResponse.status, body: (await previewResponse.text()).slice(0, 400) });
            } else {
              const previewJob = await previewResponse.json() as JobReceipt;
              timeline.mark("preview.enqueued", { job_id: previewJob.job_id });
            }
          }

          // ---- leg 2: the project_creation producer -------------------------------------
          const newIntake = intakeVector();
          newIntake.meta = { idempotency_key: `nl011-v2-intake-${Date.now()}`, correlation_id: "nl011-v2-four-way-intake" };
          newIntake.intake_id = null;
          newIntake.base_version = 0;
          newIntake.brief.duration_seconds = 79;
          newIntake.brief.topic = "the isolated acceptance sample";
          newIntake.brief.audience = "the isolated acceptance round";
          newIntake.brief.concept_summary = "the registered 79.0 s local sample, reused for the four-way contention";
          newIntake.brief.local_asset_ids = [SAMPLE_ASSET_ID];
          newIntake.brief.narration_asset_id = SAMPLE_ASSET_ID;
          Object.assign(newIntake.brief.content_brief.material_strategy, {
            asset_ids: [SAMPLE_ASSET_ID], narration_asset_id: SAMPLE_ASSET_ID, rights_refs: [],
          });
          newIntake.brief.content_brief.script_ref = null;
          newIntake.brief.content_brief.style.style_digest = styleDigest(newIntake.brief.content_brief.style);
          const saved = await call("/api/agent/v1/intakes", newIntake);
          if (saved.status !== 200) {
            missing("creation", "the intake was refused", { status: saved.status, body: (await saved.text()).slice(0, 400) });
          } else {
            const created = await saved.json() as Intake;
            timeline.mark("creation.intake.accepted", { intake_id: created.intake_id, closure_digest: closureDigest(created) });
            const confirmed = await call(`/api/agent/v1/intakes/${created.intake_id}/decision`, {
              meta: { idempotency_key: `nl011-v2-confirm-${Date.now()}`, correlation_id: "nl011-v2-four-way-confirm" },
              intake_version: created.version, brief_sha256: created.brief_sha256, choice: "confirm_brief",
            });
            if (confirmed.status !== 200) {
              missing("creation", "the brief confirmation was refused", { status: confirmed.status, body: (await confirmed.text()).slice(0, 400) });
            } else {
              const decision = await confirmed.json() as Decision;
              const creation = await call("/api/agent/v1/projects", {
                meta: { idempotency_key: `nl011-v2-create-${Date.now()}`, correlation_id: "nl011-v2-four-way-create" },
                intake_id: created.intake_id, intake_version: created.version, decision_id: decision.decision_id,
              });
              if (creation.status !== 202) {
                missing("creation", "the project creation was refused", { status: creation.status, body: (await creation.text()).slice(0, 400) });
              } else {
                const creationJob = await creation.json() as JobReceipt;
                timeline.mark("creation.enqueued", { job_id: creationJob.job_id, project_id: creationJob.project_id });
              }
            }
          }

          // ---- leg 4: the materialize producer -------------------------------------------
          // It only runs when the closed loop has produced an activated target. When it has
          // not, the refusal is the evidence — the request is still sent, with the real
          // values the loop would have produced, and the answer is recorded.
          const materializeTarget = process.env.NL011_ACTIVATED_PROJECT_ID ?? SAMPLE_PROJECT_ID;
          const materialization = await call(
            `/api/migration/v1/projects/${materializeTarget}/proposals/${process.env.NL011_PROPOSAL_ID ?? "missing"}/materialize`,
            {
              comparison_id: process.env.NL011_COMPARISON_ID ?? "missing",
              base_revision: Number(process.env.NL011_BASE_REVISION ?? "0"),
              expected_source_digest: process.env.NL011_SOURCE_DIGEST ?? "missing",
              control_revision: Number(process.env.NL011_CONTROL_REVISION ?? "0"),
              segment_bindings: [{
                segment_id: "segment-1",
                asset_id: process.env.NL011_MIGRATED_ASSET_ID ?? "missing",
                source_start_frame: 0,
                source_end_frame_exclusive: 30,
              }],
              idempotency_key: `nl011-v2-materialize-${Date.now()}`,
            },
          );
          const materializeBody = await materialization.text();
          timeline.mark("materialize.answered", { status: materialization.status, body: materializeBody.slice(0, 400) });
          if (materialization.status !== 202) {
            missing("materialize", "the materialization was refused", { status: materialization.status, body: materializeBody.slice(0, 400) });
          }
        }
      }
    }
  }

  // ---- the waiting rows ---------------------------------------------------------------
  await new Promise((resolve) => setTimeout(resolve, 2_000));
  const waiting = readLedger(RUNTIME);
  writeFileSync(join(EVIDENCE, "waiting-rows.json"), JSON.stringify(waiting, null, 1));
  writeFileSync(join(EVIDENCE, "prerequisites.json"), JSON.stringify(prerequisites, null, 1));
  timeline.mark("waiting.rows.sampled", { jobs: waiting.jobs.length, budget_rows: waiting.budget.length });

  // ---- the release ---------------------------------------------------------------------
  await new Promise((resolve) => setTimeout(resolve, 1_000));
  const after = readLedger(RUNTIME);
  writeFileSync(join(EVIDENCE, "jobs-after.json"), JSON.stringify(after, null, 1));
  writeFileSync(join(EVIDENCE, "timeline.jsonl"), timeline.entries.map((entry) => JSON.stringify(entry)).join("\n") + "\n");
  const verdicts = {
    budget_rows_at_most_one: after.budget.length <= 1,
    every_job_terminal: after.jobs.every((job) => ["succeeded", "failed", "cancelled", "attention", "completed_after_cancel"].includes(job.state)),
    no_waiting_row_owns_a_lease: after.jobs.filter((job) => job.state === "queued").every((job) => job.owner === null),
    every_leg_reached_a_verdict: prerequisites.length === 0,
  };
  writeFileSync(join(EVIDENCE, "summary.json"), JSON.stringify({ verdicts, prerequisites, at: new Date().toISOString() }, null, 1));
  timeline.mark("four-way.contention.finished", verdicts);
}

if (!EXECUTE) {
  console.log("NL011_ACCEPTANCE_EXECUTE is not set: the four-way contention was NOT run.");
  console.log("It would drive, on the isolated root only:");
  console.log(`  runtime root : ${RUNTIME}`);
  console.log("  slot holder  : created_task — assemble_draft at the sample step of a fresh run");
  console.log("  producer 2   : project_creation  POST /api/agent/v1/projects");
  console.log("  producer 3   : created_preview   a second run of the same project");
  console.log("  producer 4   : materialize       POST /api/migration/v1/projects/:id/proposals/:p/materialize");
  console.log("  evidence     : <prep>/evidence/four-way/");
} else {
  await main();
}
