/**
 * NL-011 · the isolated v2 acceptance · the helper of the controlled interruption.
 *
 * Two modes, both against the isolated runtime only:
 *
 *   enqueue                       prepare and authorize a run of the 79-second project and
 *                                 submit a real native draft through
 *                                 POST /api/agent/v1/projects/:id/tasks, then wait until the
 *                                 job is actually running with a lease owner; print the job
 *                                 identity and the ledger facts of that moment.
 *   observe <project> <job>       poll GET /api/agent/v1/projects/:id/jobs/:job until it is
 *                                 terminal, then print the final receipt and the ledger.
 *
 * It writes nothing into the ledger: it only reads, and it only calls the production
 * routes. The interruption itself is done by the shell driver, which owns the process tree.
 */
import { join } from "node:path";
import { caller, draftTaskBody, openSession, prepareAuthorizedRun, readContext, readLedger, recordedContentDecision, refsOfKind, artifactKinds } from "./nl011-v2-isolated-host.js";
import type { JobReceipt, Ref } from "../../../src/contracts/agent-driven-types.js";

const PREP = process.env.NL011_PREP_ROOT;
if (PREP === undefined) throw new Error("NL011_PREP_ROOT_REQUIRED");
const RUNTIME = join(PREP, "runtime");
const SAMPLE_PROJECT_ID = process.env.NL011_SAMPLE_PROJECT_ID ?? "project_d0d9e3eae3eb4169b24b0b0c382d3b3f";

async function waitForJob(call: ReturnType<typeof caller>, projectId: string, jobId: string, accept: (job: JobReceipt) => boolean, timeoutMs: number): Promise<JobReceipt> {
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
  throw new Error(`JOB_DID_NOT_REACH_THE_EXPECTED_STATE:${jobId}:${last?.state ?? "unknown"}`);
}

async function enqueue(): Promise<void> {
  const session = await openSession(RUNTIME);
  const call = caller(session);
  const context = await readContext(call, SAMPLE_PROJECT_ID);
  const projectFacts = recordedContentDecision(RUNTIME);
  if (context === undefined || projectFacts === undefined) {
    throw new Error(`PREREQUISITE_MISSING:context=${context === undefined ? "unreadable" : "read"}:decision=${projectFacts === undefined ? "none" : "present"}`);
  }
  const artifacts = artifactKinds(RUNTIME, SAMPLE_PROJECT_ID);
  const inputRefs = [
    refsOfKind(artifacts, "script")[0],
    refsOfKind(artifacts, "storyboard")[0],
  ].filter((ref): ref is Ref => ref !== undefined);
  const styleRef = context.active_run?.scope.style_ref ?? context.artifacts[0];
  if (inputRefs.length !== 2 || styleRef === undefined) throw new Error("PREREQUISISITE_MISSING:the_script_and_the_storyboard");
  const authorized = await prepareAuthorizedRun(call, SAMPLE_PROJECT_ID, "interrupt", {
    intakeDecisionId: projectFacts.decisionId,
    inputDigest: projectFacts.closureDigest,
    inputRefs,
    styleRef,
    templateId: "personal-short-film",
    correlationId: "nl011-v2-controlled-interruption",
  });
  if (authorized.run === undefined) throw new Error(`RUN_REFUSED:${JSON.stringify(authorized.refusal)}`);
  const task = draftTaskBody({
    projectId: SAMPLE_PROJECT_ID,
    context,
    authorized: authorized.run,
    inputRefs,
    closureDigest: projectFacts.closureDigest,
    idempotencyKey: `nl011-v2-interrupt-${Date.now()}`,
    correlationId: "nl011-v2-controlled-interruption",
  });
  const response = await call(`/api/agent/v1/projects/${SAMPLE_PROJECT_ID}/tasks`, task);
  if (response.status !== 202) throw new Error(`TASK_REFUSED:${response.status}:${await response.text()}`);
  const job = await response.json() as JobReceipt;
  const running = await waitForJob(call, SAMPLE_PROJECT_ID, job.job_id, (value) => value.state === "running" || ["succeeded", "failed", "attention"].includes(value.state), 120_000);
  const ledger = readLedger(RUNTIME);
  const row = ledger.jobs.find((candidate) => candidate.job_id === job.job_id);
  console.log(JSON.stringify({
    job_id: job.job_id,
    project_id: SAMPLE_PROJECT_ID,
    run_id: authorized.run.run.run_id,
    observed_state: running.state,
    row: row ?? null,
    budget: ledger.budget,
    events: ledger.events.filter((event) => event.job_id === job.job_id),
  }, null, 1));
}

async function observe(projectId: string, jobId: string): Promise<void> {
  const session = await openSession(RUNTIME);
  const call = caller(session);
  const terminal = await waitForJob(call, projectId, jobId, (value) => ["succeeded", "failed", "cancelled", "attention"].includes(value.state), 180_000);
  const ledger = readLedger(RUNTIME);
  console.log(JSON.stringify({
    job_id: jobId,
    final: terminal,
    row: ledger.jobs.find((candidate) => candidate.job_id === jobId) ?? null,
    events: ledger.events.filter((event) => event.job_id === jobId),
    all_jobs: ledger.jobs,
  }, null, 1));
}

const [mode, projectId, jobId] = process.argv.slice(2);
if (mode === "enqueue") await enqueue();
else if (mode === "observe") {
  if (projectId === undefined || jobId === undefined) throw new Error("observe_needs_a_project_and_a_job");
  await observe(projectId, jobId);
} else throw new Error("use enqueue or observe <project> <job>");
