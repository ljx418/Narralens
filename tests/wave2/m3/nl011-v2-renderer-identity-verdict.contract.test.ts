/**
 * NL-011 · the isolated v2 Host driver · the renderer identity verdict — CONTRACT TEST.
 *
 * WHAT THIS IS, AND WHAT IT IS NOT.
 *
 * This is a contract test over the PURE criteria and over the round's aggregation: it
 * checks the shape of the facts the round hands over, the polarity of the rules that
 * judge them, and the verdicts, reasons and exit code the round ends up with. It is
 * NOT execution evidence. No Host was started, no renderer ran, no round was executed,
 * no artifact was produced, and nothing here closes the renderer identity of an
 * execution-time round.
 *
 * It lives under `tests/` so that the repository's DEFAULT test gate runs it: a rule
 * that only runs under a private configuration is a rule nobody guards.
 *
 * THE RULES BEING TESTED ARE FAIL-CLOSED AND HAVE NO EXCEPTION PATH:
 *
 *   - the PROXY leg and the NATIVE leg are two different renderers that produced two
 *     different artifacts, so neither may be satisfied by the other's record;
 *   - a version BANNER is not an identity: without the absolute path and the digest of
 *     the binary that really ran, the leg stays OPEN — it never becomes BOUND on a
 *     banner and a proxy digest alone;
 *   - the native preview has to name the two tools that really made it — the Chromium
 *     and the ffmpeg — as TWO DIFFERENT entries, matched by CANONICAL name, each with
 *     its own absolute path and its own digest. A combined name such as
 *     "chromium+ffmpeg" names neither of them, and the same tool twice is not two
 *     tools;
 *   - the round's anchor is the source the round's OWN TASK prepared. Zero such
 *     sources and more than one such source are both refused;
 *   - the receipt's OWN claims are checked against that anchor. The receipt's job is
 *     the job that PREPARED THE SOURCE — the round's task job. It is NOT the preview
 *     job: the preview worker enqueues a job of its own, and the receipt contract has
 *     no field for that one at all, so comparing the two would compare two different
 *     namespaces and could never match;
 *   - a receipt that is entirely SELF-CONSISTENT but belongs to another round is still
 *     refused: self-consistency is not membership;
 *   - an "unknown" version, an identity that is not bound to this round's artifact, an
 *     identity read from the wrong source and a failed read are all refusals;
 *   - a fact that has no source YET is OPEN, not accepted — and OPEN blocks the round
 *     exactly like a refusal does.
 *
 * Both legs are OPEN in the implementation today: a materialization's tool record
 * carries a banner and no binary, and a prepared preview's receipt carries no renderer
 * identity field at all. Those are missing contracts, and this file records them as
 * such: the fixtures below spell out what the producing side has to write before either
 * leg can ever be BOUND.
 *
 * Every case below is a control: a green case shows the rule accepts the honest shape,
 * and its red twin shows the rule rejects the shape the round has to rule out. A rule
 * that cannot fail proves nothing, so each negative control states the exact reason it
 * expects, and a case that fails for a different reason is a failure of this test, not
 * a pass.
 */
import { expect, it } from "vitest";
import {
  aggregateRoundVerdicts,
  canonicalRendererTool,
  judgeNativeRendererIdentity,
  judgeProxyRendererIdentity,
  judgeRendererIdentity,
  RENDERER_IDENTITY_REQUIRED_TOOLS,
  RENDERER_IDENTITY_SOURCE,
  type NativeRendererIdentityFacts,
  type ProxyRendererIdentityFacts,
  type RendererIdentityVerdict,
} from "../../../docs/execution/nl-011-queue-recovery/nl011-v2-materialize-host-verdicts.js";

/** A digest of the proxy of the round. */
const PROXY_SHA = "a".repeat(64);
/** A digest of the preview artifact of the round. */
const PREVIEW_SHA = "b".repeat(64);
/** The digest of the Chromium that really produced the preview. */
const CHROMIUM_SHA = "c".repeat(64);
/** The digest of the ffmpeg that really produced the preview. */
const FFMPEG_SHA = "d".repeat(64);
/** The digest of the ffmpeg that really produced the proxy. */
const PROXY_FFMPEG_SHA = "e".repeat(64);

/** The TASK job of the round — the job that prepared the source. */
const TASK_JOB_ID = "job_task_of_this_round";
/** The PREVIEW job of the round — a job of the preview worker's own. */
const PREVIEW_JOB_ID = "job_preview_of_this_round";
/** The prepared source the round's own task prepared. */
const ROUND_SOURCE_ID = "psrc_of_this_round";
/** The run of the round. */
const RUN_ID = "run_of_this_round";
/** The project of the round. */
const PROJECT_ID = "proj_of_this_round";

/** The proxy leg's facts, in the honest shape. */
const boundProxy = (): ProxyRendererIdentityFacts => ({
  materialization_id: "mat_round",
  identity_source: RENDERER_IDENTITY_SOURCE.proxy,
  recorded_profile_id: "compare-proxy",
  recorded_version: "ffmpeg version 6.0",
  recorded_binary_path: "/usr/bin/ffmpeg",
  recorded_binary_sha256: PROXY_FFMPEG_SHA,
  recorded_artifact_sha256: PROXY_SHA,
  round_artifact_sha256: PROXY_SHA,
  read_error: null,
});

/** The proxy leg's facts as the record carries them TODAY: a banner and nothing else. */
const bannerOnlyProxy = (): ProxyRendererIdentityFacts => ({
  ...boundProxy(),
  recorded_binary_path: null,
  recorded_binary_sha256: null,
});

/**
 * The native leg's facts, in the honest shape — the one the contract has to produce.
 *
 * The two job ids are DIFFERENT on purpose: the receipt names the task job, and the
 * preview job is a job of its own. A fixture that wrote the same id on both sides
 * would hide the very defect this file exists to keep fixed.
 */
const boundNative = (): NativeRendererIdentityFacts => ({
  preview_job_id: PREVIEW_JOB_ID,
  task_job_id: TASK_JOB_ID,
  round_source_id: ROUND_SOURCE_ID,
  round_source_row_count: 1,
  preview_input_source_id: ROUND_SOURCE_ID,
  round_run_id: RUN_ID,
  round_project_id: PROJECT_ID,
  identity_source: RENDERER_IDENTITY_SOURCE.native,
  recorded_tools: [
    { tool: "chromium-headless-shell", binary_path: "/opt/chromium/headless_shell", binary_sha256: CHROMIUM_SHA },
    { tool: "ffmpeg", binary_path: "/usr/bin/ffmpeg", binary_sha256: FFMPEG_SHA },
  ],
  recorded_artifact_sha256: PREVIEW_SHA,
  round_artifact_sha256: PREVIEW_SHA,
  receipt_job_id: TASK_JOB_ID,
  receipt_source_id: ROUND_SOURCE_ID,
  receipt_run_id: RUN_ID,
  receipt_project_id: PROJECT_ID,
  read_error: null,
});

/** The native leg with no identity recorded at all — today's real state. */
const openNative = (): NativeRendererIdentityFacts => ({
  ...boundNative(),
  recorded_tools: [],
  recorded_artifact_sha256: null,
});

/* ------------------------------------------------------------------ the proxy leg */

it("a round whose two renderers are both named and bound is the only shape that passes", () => {
  const verdict = judgeRendererIdentity({ proxy: boundProxy(), native: boundNative() });
  expect(verdict.ok).toBe(true);
  expect(verdict.status).toBe("BOUND");
  expect(verdict.reasons).toEqual([]);
  expect(verdict.legs.map((leg) => leg.status)).toEqual(["BOUND", "BOUND"]);
});

it("a banner and a proxy digest are NOT an identity: the proxy leg stays OPEN without the binary", () => {
  const leg = judgeProxyRendererIdentity(bannerOnlyProxy());
  expect(leg.status).toBe("OPEN");
  expect(leg.reasons.join(" ")).toContain("exact binary path is not recorded");
  expect(leg.reasons.join(" ")).toContain("exact binary digest is not recorded");
  const verdict = judgeRendererIdentity({ proxy: bannerOnlyProxy(), native: boundNative() });
  expect(verdict.ok).toBe(false);
  expect(verdict.status).toBe("OPEN");
});

it("the proxy's identity must be there: a row without one stays OPEN", () => {
  const leg = judgeProxyRendererIdentity({
    ...boundProxy(), recorded_profile_id: null, recorded_version: null,
  });
  expect(leg.status).toBe("OPEN");
  expect(leg.reasons.join(" ")).toContain("carries no renderer identity");
});

it("'unknown' is not a version: the proxy's identity is refused when it names one", () => {
  const leg = judgeProxyRendererIdentity({ ...boundProxy(), recorded_version: "unknown" });
  expect(leg.status).toBe("REFUSED");
  expect(leg.reasons.join(" ")).toContain("unknown version");
});

it("an empty version is a missing identity, not a version", () => {
  const leg = judgeProxyRendererIdentity({ ...boundProxy(), recorded_version: "" });
  expect(leg.status).toBe("OPEN");
  expect(leg.reasons.join(" ")).toContain("carries no renderer identity");
});

it("a value that is not a string at all is a missing identity", () => {
  const facts = { ...boundProxy(), recorded_version: undefined as unknown as string | null };
  const leg = judgeProxyRendererIdentity(facts);
  expect(leg.status).toBe("OPEN");
  expect(leg.reasons.join(" ")).toContain("carries no renderer identity");
});

it("the proxy's identity must belong to THIS round's proxy", () => {
  const leg = judgeProxyRendererIdentity({ ...boundProxy(), recorded_artifact_sha256: "f".repeat(64) });
  expect(leg.status).toBe("REFUSED");
  expect(leg.reasons.join(" ")).toContain("not bound to this round's proxy");
});

it("the proxy's identity may not come from the preview's receipt", () => {
  const leg = judgeProxyRendererIdentity({
    ...boundProxy(),
    identity_source: RENDERER_IDENTITY_SOURCE.native,
  });
  expect(leg.status).toBe("REFUSED");
  expect(leg.reasons.join(" ")).toContain("not from materialization_row");
});

it("a read that failed is a refusal, not an absence", () => {
  const leg = judgeProxyRendererIdentity({ ...boundProxy(), read_error: "the ledger was unreadable" });
  expect(leg.status).toBe("REFUSED");
  expect(leg.reasons.join(" ")).toContain("could not be read");
});

/* ------------------------------------------------------------------ the native leg */

it("the native leg is OPEN while the receipt carries no identity: a missing source, not a defect", () => {
  const facts = openNative();
  const leg = judgeNativeRendererIdentity(facts);
  expect(leg.status).toBe("OPEN");
  expect(leg.reasons.join(" ")).toContain("carries no renderer identity");
  const verdict = judgeRendererIdentity({ proxy: boundProxy(), native: facts });
  expect(verdict.ok).toBe(false);
  expect(verdict.status).toBe("OPEN");
});

it("the receipt's job is the TASK job, and the preview job is a job of its own", () => {
  // The legal instance: the receipt names the job that prepared the source.
  const leg = judgeNativeRendererIdentity(boundNative());
  expect(leg.status).toBe("BOUND");
  expect(leg.reasons).toEqual([]);
  // The receipt has no field for the preview job, so a receipt that claims to be about
  // the preview job is not about the round's task and is refused.
  const wrong = judgeNativeRendererIdentity({ ...boundNative(), receipt_job_id: PREVIEW_JOB_ID });
  expect(wrong.status).toBe("REFUSED");
  expect(wrong.reasons.join(" ")).toContain("not this round's receipt");
});

it("a self-consistent receipt of ANOTHER round is refused: consistency is not membership", () => {
  // An old preview and its receipt, entirely self-consistent: the receipt names its own
  // job, its own source, its own run and its own project, and the preview input names
  // the same source. None of it belongs to the round's task.
  const foreign: NativeRendererIdentityFacts = {
    ...boundNative(),
    round_source_id: ROUND_SOURCE_ID,
    round_source_row_count: 1,
    preview_input_source_id: "psrc_of_another_round",
    receipt_job_id: "job_task_of_another_round",
    receipt_source_id: "psrc_of_another_round",
    receipt_run_id: "run_of_another_round",
    receipt_project_id: "proj_of_another_round",
  };
  const leg = judgeNativeRendererIdentity(foreign);
  expect(leg.status).toBe("REFUSED");
  expect(leg.reasons.join(" ")).toContain("not this round's receipt");
  expect(leg.reasons.join(" ")).toContain("not spawned from this round's prepared source");
});

it("the preview has to be spawned from the round's own prepared source", () => {
  const leg = judgeNativeRendererIdentity({
    ...boundNative(),
    preview_input_source_id: "psrc_of_another_round",
  });
  expect(leg.status).toBe("REFUSED");
  expect(leg.reasons.join(" ")).toContain("not spawned from this round's prepared source");
});

it("the receipt's source must be the round's own source", () => {
  const leg = judgeNativeRendererIdentity({
    ...boundNative(),
    receipt_source_id: "psrc_of_another_round",
  });
  expect(leg.status).toBe("REFUSED");
  expect(leg.reasons.join(" ")).toContain("not this round's receipt");
});

it("a round whose task prepared NO source is refused", () => {
  const leg = judgeNativeRendererIdentity({ ...boundNative(), round_source_row_count: 0, round_source_id: null });
  expect(leg.status).toBe("REFUSED");
  expect(leg.reasons.join(" ")).toContain("prepared no source");
});

it("a round whose task prepared MORE THAN ONE source is refused: the source has to be one thing", () => {
  const leg = judgeNativeRendererIdentity({ ...boundNative(), round_source_row_count: 2, round_source_id: null });
  expect(leg.status).toBe("REFUSED");
  expect(leg.reasons.join(" ")).toContain("prepared more than one source");
});

it("the receipt's own run has to be the round's", () => {
  const leg = judgeNativeRendererIdentity({ ...boundNative(), receipt_run_id: "run_of_another_round" });
  expect(leg.status).toBe("REFUSED");
  expect(leg.reasons.join(" ")).toContain("not this round's receipt");
});

it("the receipt's own project has to be the round's", () => {
  const leg = judgeNativeRendererIdentity({ ...boundNative(), receipt_project_id: "proj_of_another_round" });
  expect(leg.status).toBe("REFUSED");
  expect(leg.reasons.join(" ")).toContain("not this round's receipt");
});

it("a receipt that names no run at all is refused: an unnamed claim is not a match", () => {
  const leg = judgeNativeRendererIdentity({ ...boundNative(), receipt_run_id: null });
  expect(leg.status).toBe("REFUSED");
  expect(leg.reasons.join(" ")).toContain("names no run");
});

it("the native identity must belong to THIS round's preview", () => {
  const leg = judgeNativeRendererIdentity({ ...boundNative(), recorded_artifact_sha256: "0".repeat(64) });
  expect(leg.status).toBe("REFUSED");
  expect(leg.reasons.join(" ")).toContain("not bound to this round's preview");
});

it("the native identity may not come from the materialization row", () => {
  const leg = judgeNativeRendererIdentity({
    ...boundNative(),
    identity_source: RENDERER_IDENTITY_SOURCE.proxy,
  });
  expect(leg.status).toBe("REFUSED");
  expect(leg.reasons.join(" ")).toContain("not from preview_receipt");
});

/* ------------------------------------------------- the named tools (canonical names) */

it("the two tools are matched by canonical name", () => {
  expect(canonicalRendererTool("chromium")).toBe("chromium");
  expect(canonicalRendererTool("ffmpeg")).toBe("ffmpeg");
  // The one stated compatibility: the Chromium the renderer launches is the headless shell.
  expect(canonicalRendererTool("chromium-headless-shell")).toBe("chromium");
  expect(canonicalRendererTool("ffprobe")).toBeNull();
  expect(canonicalRendererTool("chromium+ffmpeg")).toBeNull();
  expect(canonicalRendererTool("FFMPEG")).toBe("ffmpeg");
});

it("a non-empty tool list is not an identity: the native leg has to name the Chromium", () => {
  const leg = judgeNativeRendererIdentity({
    ...boundNative(),
    recorded_tools: [{ tool: "ffmpeg", binary_path: "/usr/bin/ffmpeg", binary_sha256: FFMPEG_SHA }],
  });
  expect(leg.status).toBe("REFUSED");
  expect(leg.reasons.join(" ")).toContain("names no chromium");
});

it("a non-empty tool list is not an identity: the native leg has to name the ffmpeg", () => {
  const leg = judgeNativeRendererIdentity({
    ...boundNative(),
    recorded_tools: [
      { tool: "chromium-headless-shell", binary_path: "/opt/chromium/headless_shell", binary_sha256: CHROMIUM_SHA },
    ],
  });
  expect(leg.status).toBe("REFUSED");
  expect(leg.reasons.join(" ")).toContain("names no ffmpeg");
});

it("the same tool twice is not the two tools that made the preview", () => {
  const leg = judgeNativeRendererIdentity({
    ...boundNative(),
    recorded_tools: [
      { tool: "ffmpeg", binary_path: "/usr/bin/ffmpeg", binary_sha256: FFMPEG_SHA },
      { tool: "ffmpeg", binary_path: "/usr/bin/ffmpeg", binary_sha256: FFMPEG_SHA },
    ],
  });
  expect(leg.status).toBe("REFUSED");
  expect(leg.reasons.join(" ")).toContain("names ffmpeg twice");
});

it("a combined name is neither tool: it is refused, not counted for both", () => {
  const leg = judgeNativeRendererIdentity({
    ...boundNative(),
    recorded_tools: [
      { tool: "chromium+ffmpeg", binary_path: "/usr/bin/ffmpeg", binary_sha256: FFMPEG_SHA },
    ],
  });
  expect(leg.status).toBe("REFUSED");
  expect(leg.reasons.join(" ")).toContain("combined tool");
  expect(leg.reasons.join(" ")).toContain("names no chromium");
  expect(leg.reasons.join(" ")).toContain("names no ffmpeg");
});

it("the two tools have to be TWO DIFFERENT entries, each with its own path and digest", () => {
  const leg = judgeNativeRendererIdentity({
    ...boundNative(),
    recorded_tools: [
      { tool: "chromium", binary_path: "/opt/chromium/headless_shell", binary_sha256: CHROMIUM_SHA },
      { tool: "ffmpeg", binary_path: "/usr/bin/ffmpeg", binary_sha256: FFMPEG_SHA },
    ],
  });
  expect(leg.status).toBe("BOUND");
  expect(RENDERER_IDENTITY_REQUIRED_TOOLS).toEqual(["chromium", "ffmpeg"]);
});

it("the native identity must name an ABSOLUTE binary: a command name is not an identity", () => {
  const leg = judgeNativeRendererIdentity({
    ...boundNative(),
    recorded_tools: [{ tool: "ffmpeg", binary_path: "ffmpeg", binary_sha256: FFMPEG_SHA }],
  });
  expect(leg.status).toBe("REFUSED");
  expect(leg.reasons.join(" ")).toContain("no absolute binary");
});

it("the native identity must name the digest of the binary that ran", () => {
  const leg = judgeNativeRendererIdentity({
    ...boundNative(),
    recorded_tools: [
      { tool: "chromium-headless-shell", binary_path: "/opt/chromium/headless_shell", binary_sha256: null },
    ],
  });
  expect(leg.status).toBe("REFUSED");
  expect(leg.reasons.join(" ")).toContain("no digest");
});

it("the two legs never cross: the proxy's identity cannot satisfy the native leg", () => {
  const proxy = boundProxy();
  const native: NativeRendererIdentityFacts = {
    ...boundNative(),
    recorded_tools: [{ tool: "ffmpeg", binary_path: "/usr/bin/ffmpeg", binary_sha256: FFMPEG_SHA }],
    identity_source: RENDERER_IDENTITY_SOURCE.proxy,
  };
  expect(judgeProxyRendererIdentity(proxy).status).toBe("BOUND");
  expect(judgeNativeRendererIdentity(native).status).toBe("REFUSED");
});

it("a refusal outranks an open leg: the round's status names the worse of the two", () => {
  const verdict = judgeRendererIdentity({
    proxy: { ...boundProxy(), recorded_version: "unknown" },
    native: openNative(),
  });
  expect(verdict.ok).toBe(false);
  expect(verdict.status).toBe("REFUSED");
  expect(verdict.reasons.join(" ")).toContain("proxy:");
  expect(verdict.reasons.join(" ")).toContain("native:");
});

it("both legs open — the state of the tree today — still block the round", () => {
  const verdict = judgeRendererIdentity({ proxy: bannerOnlyProxy(), native: openNative() });
  expect(verdict.ok).toBe(false);
  expect(verdict.status).toBe("OPEN");
  expect(verdict.reasons.join(" ")).toContain("proxy:");
  expect(verdict.reasons.join(" ")).toContain("native:");
});

/* ----------------------------------------------------- the round's aggregation and exit */

it("the aggregation writes the verdicts, the reasons and the exit code together", () => {
  const identity = judgeRendererIdentity({ proxy: boundProxy(), native: boundNative() });
  const aggregated = aggregateRoundVerdicts({
    round_verdicts: { one_budget_row_of_capacity_one: true, the_host_closed_in_time: true },
    round_failures: [],
    driver_verdicts: { every_leg_reached_a_verdict: true, the_contention_observation_came_back_whole: true },
    renderer_identity: identity,
  });
  expect(aggregated.exit_code).toBe(0);
  expect(aggregated.failed).toEqual([]);
  expect(aggregated.failures).toEqual([]);
  expect(aggregated.verdicts.the_renderer_identity_is_bound_to_this_round).toBe(true);
  expect(aggregated.verdicts.one_budget_row_of_capacity_one).toBe(true);
  expect(aggregated.verdicts.every_leg_reached_a_verdict).toBe(true);
  expect(Object.keys(aggregated.verdicts)).toHaveLength(5);
});

it("an OPEN renderer identity fails the round and exits non-zero", () => {
  const identity = judgeRendererIdentity({ proxy: bannerOnlyProxy(), native: openNative() });
  const aggregated = aggregateRoundVerdicts({
    round_verdicts: { one_budget_row_of_capacity_one: true },
    round_failures: [],
    driver_verdicts: { every_leg_reached_a_verdict: true },
    renderer_identity: identity,
  });
  expect(aggregated.exit_code).toBe(1);
  expect(aggregated.failed).toContain("the_renderer_identity_is_bound_to_this_round");
  expect(aggregated.verdicts.the_renderer_identity_is_bound_to_this_round).toBe(false);
  // The reason is named, not only counted.
  expect(aggregated.failures.join(" ")).toContain("renderer-identity:");
  expect(aggregated.failures.join(" ")).toContain("native:");
});

it("a REFUSED renderer identity fails the round and exits non-zero as well", () => {
  const identity = judgeRendererIdentity({
    proxy: { ...boundProxy(), recorded_version: "unknown" },
    native: boundNative(),
  });
  const aggregated = aggregateRoundVerdicts({
    round_verdicts: { one_budget_row_of_capacity_one: true },
    round_failures: [],
    driver_verdicts: { every_leg_reached_a_verdict: true },
    renderer_identity: identity,
  });
  expect(aggregated.exit_code).toBe(1);
  expect(aggregated.failed).toContain("the_renderer_identity_is_bound_to_this_round");
  expect(aggregated.failures.join(" ")).toContain("proxy:");
});

it("another gate failing still fails the round: the aggregation never hides a failure", () => {
  const identity = judgeRendererIdentity({ proxy: boundProxy(), native: boundNative() });
  const aggregated = aggregateRoundVerdicts({
    round_verdicts: { one_budget_row_of_capacity_one: false },
    round_failures: ["budget: the capacity is two"],
    driver_verdicts: { every_leg_reached_a_verdict: true },
    renderer_identity: identity,
  });
  expect(aggregated.exit_code).toBe(1);
  expect(aggregated.failed).toEqual(["one_budget_row_of_capacity_one"]);
  expect(aggregated.failures).toContain("budget: the capacity is two");
});

it("the aggregation cannot turn a failed verdict into a green one", () => {
  const identity: RendererIdentityVerdict = {
    ok: false,
    status: "REFUSED",
    reasons: ["proxy: the proxy renderer's identity names an unknown version"],
    legs: [],
  };
  const aggregated = aggregateRoundVerdicts({
    round_verdicts: {},
    round_failures: [],
    driver_verdicts: {},
    renderer_identity: identity,
  });
  expect(aggregated.verdicts.the_renderer_identity_is_bound_to_this_round).toBe(false);
  expect(aggregated.exit_code).toBe(1);
});
