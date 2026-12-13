/**
 * NL-009 R3: an unsettled fact outranks file isolation.
 *
 * Isolation is a courtesy to the bytes. It is not an authority over the outcome, and it
 * may never decide what a caller is told: a group that was never shown to be gone has to
 * be reported as needing reconciliation whether or not the filesystem cooperated. So no
 * part of isolation - not the directory creation, not the rename - may throw, and no
 * isolation failure may turn `requires_reconciliation` into an ordinary failure, or into
 * a publication, or into a released attempt.
 *
 * The isolation address is unique per JOB and per LEASE ATTEMPT and it is derived and
 * checked by the store itself: two jobs at the same attempt number can never land in the
 * same directory, and a path that is not this store's own staging directory is refused.
 *
 * The faults are real filesystem faults, not stubs: the quarantine root is a regular
 * FILE, so the real `mkdir` fails for real, at the real boundary where the service
 * isolates the bytes.
 */
import { readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it } from "vitest";
import { PublishedPackageStore } from "../../../src/host/delivery/published-package-store.js";
import { SnapshotRenderService } from "../../../src/host/render/render-snapshot.js";
import { NativeRenderCancelled, type NativeRenderPort, type NativeRenderRequest } from "../../../src/host/render/native-renderer.js";
import type {
  AttemptFencePort,
  DeliveryCommitPort,
  RenderBoundary,
  RenderBoundaryHooks,
  RenderRequest,
  SnapshotReadPort,
} from "../../../src/host/render/ports.js";
import { computeRenderConfigDigest } from "../../../src/host/render/render-profile.js";
import { RENDER_PIN } from "../../../src/host/render/upstream-pin.js";
import { makeClosure, renderSpec, runnerOf, temporaryDirectory } from "./support.js";

const dirs: string[] = [];

afterEach(async () => {
  while (dirs.length > 0) {
    const path = dirs.pop()!;
    await rm(path, { recursive: true, force: true });
  }
});

async function directory(label: string): Promise<string> {
  const path = await temporaryDirectory(label);
  dirs.push(path);
  return path;
}

const spec = () => renderSpec({
  config_digest: computeRenderConfigDigest({
    render_spec: renderSpec(),
    upstream_sha: RENDER_PIN.upstream_sha,
    worker_sha256: RENDER_PIN.worker_sha256,
  }),
});

it("isolates two jobs at the same attempt into two different directories", async () => {
  const store = new PublishedPackageStore({ root: await directory("quarantine-address") });
  await store.prepare();

  const first = await store.createStaging("attempt");
  const second = await store.createStaging("attempt");
  await writeFile(join(first, "film.mp4"), "one", "utf8");
  await writeFile(join(second, "film.mp4"), "two", "utf8");

  const a = await store.quarantineStaging(first, "unsettled-1", { job_id: "job-a", attempt: 1 });
  const b = await store.quarantineStaging(second, "unsettled-1", { job_id: "job-b", attempt: 1 });

  expect(a).not.toBeNull();
  expect(b).not.toBeNull();
  expect(a).not.toBe(b);
  // Neither isolation moved over the other: each directory still holds its own bytes.
  expect((await readdir(store.quarantineDir)).sort()).toEqual([a!, b!].map((path) => path.slice(store.quarantineDir.length + 1)).sort());
  expect(await readdir(a!)).toEqual(["film.mp4"]);
  expect(await readdir(b!)).toEqual(["film.mp4"]);
  expect(a!.startsWith(store.quarantineDir)).toBe(true);
  expect(b!.startsWith(store.quarantineDir)).toBe(true);
}, 60_000);

it("keeps two attempts of one job apart as well", async () => {
  const store = new PublishedPackageStore({ root: await directory("quarantine-attempt") });
  await store.prepare();

  const first = await store.createStaging("attempt");
  const second = await store.createStaging("attempt");
  await writeFile(join(first, "film.mp4"), "one", "utf8");
  await writeFile(join(second, "film.mp4"), "two", "utf8");

  const a = await store.quarantineStaging(first, "unsettled-1", { job_id: "job-a", attempt: 1 });
  const b = await store.quarantineStaging(second, "unsettled-2", { job_id: "job-a", attempt: 2 });

  expect(a).not.toBeNull();
  expect(b).not.toBeNull();
  expect(a).not.toBe(b);
}, 60_000);

it("refuses a path that is not this store's own staging directory", async () => {
  const store = new PublishedPackageStore({ root: await directory("quarantine-containment") });
  await store.prepare();
  const outside = await directory("outside");
  await writeFile(join(outside, "film.mp4"), "not ours", "utf8");

  expect(await store.quarantineStaging(outside, "unsettled-1", { job_id: "job-a", attempt: 1 })).toBeNull();
  expect(await store.quarantineStaging(store.stagingDir, "unsettled-1", { job_id: "job-a", attempt: 1 })).toBeNull();
  expect(await store.quarantineStaging(join(store.stagingDir, "..", "elsewhere"), "unsettled-1", { job_id: "job-a", attempt: 1 })).toBeNull();
  // The stranger's file was not moved.
  expect(await readdir(outside)).toEqual(["film.mp4"]);
}, 60_000);

it("never throws when the isolation directory cannot be created", async () => {
  const root = await directory("quarantine-fault");
  // A real fault: the quarantine root is a regular file, so the real mkdir fails.
  const blocked = join(root, "quarantine");
  await writeFile(blocked, "not a directory", "utf8");
  const store = new PublishedPackageStore({ root, quarantine_dir: blocked });
  const staging = await store.createStaging("attempt");
  await writeFile(join(staging, "film.mp4"), "bytes", "utf8");

  const isolated = await store.quarantineStaging(staging, "unsettled-1", { job_id: "job-a", attempt: 1 });

  expect(isolated).toBeNull();
  // Nothing was lost: the bytes are still where they were.
  expect(await readdir(staging)).toEqual(["film.mp4"]);
}, 60_000);

/** A renderer whose group was never shown to be gone. */
function unsettledRenderer(fault: () => Promise<void>): NativeRenderPort {
  return {
    async render(_request: NativeRenderRequest) {
      // The real dispatch boundary: the service has already prepared the store, and the
      // filesystem turns hostile from here on.
      await fault();
      throw new NativeRenderCancelled("the render was cancelled", false);
    },
  };
}

/** A renderer that writes a file, like the real one does. */
function writingRenderer(): NativeRenderPort {
  return {
    async render(request: NativeRenderRequest) {
      await writeFile(request.out_path, "the rendered film", "utf8");
      return { out_path: request.out_path, lines: [], elapsed_ms: 1 };
    },
  };
}

/** The store, watching every isolation the service asks it for. */
class RecordingStore extends PublishedPackageStore {
  readonly isolated: Array<string | null> = [];

  override async quarantineStaging(
    stagingDir: string,
    label: string,
    scope?: { readonly job_id?: string; readonly attempt?: number },
  ): Promise<string | null> {
    const result = await super.quarantineStaging(stagingDir, label, scope);
    this.isolated.push(result);
    return result;
  }
}

interface FaultHarness {
  readonly service: SnapshotRenderService;
  readonly closure: Awaited<ReturnType<typeof makeClosure>>;
  readonly packages: RecordingStore;
  readonly released: () => number;
  readonly commits: unknown[];
  readonly requests: () => RenderRequest;
}

async function faultHarness(input: {
  readonly label: string;
  readonly renderer: (fault: () => Promise<void>) => NativeRenderPort;
  readonly qc?: Parameters<typeof runnerOf>[0];
  /** The real callback boundary at which the filesystem turns hostile. */
  readonly fault_boundary?: RenderBoundary;
}): Promise<FaultHarness> {
  const source = await directory(`${input.label}-source`);
  const deliveryRoot = await directory(`${input.label}-delivery`);
  const closure = await makeClosure({ directory: source, with_asset: true, with_supplement: true });
  const packages = new RecordingStore({ root: deliveryRoot });

  // A real fault, armed after the store has prepared itself: the quarantine root becomes
  // a regular FILE, so the real `mkdir` inside `quarantineStaging` fails for real.
  const fault = async (): Promise<void> => {
    await rm(packages.quarantineDir, { recursive: true, force: true });
    await writeFile(packages.quarantineDir, "not a directory", "utf8");
  };

  let released = 0;
  const fence: AttemptFencePort = {
    async claimAttempt() { return true; },
    async checkAttempt() { return "proceed"; },
    async releaseAttempt() { released += 1; },
  };
  const commits: unknown[] = [];
  const commit: DeliveryCommitPort = {
    async commitReady(request) { commits.push(request); },
  };
  const snapshots: SnapshotReadPort = { async readSnapshot() { return closure; } };
  const hooks: RenderBoundaryHooks = {
    async onBoundary(boundary) {
      if (input.fault_boundary !== undefined && boundary === input.fault_boundary) await fault();
    },
  };

  const service = new SnapshotRenderService({
    snapshots,
    fence,
    commit,
    packages,
    native_renderer: input.renderer(fault),
    upstream_root: join(source, "no-checkout-here"),
    hooks,
    qc_runner: runnerOf(input.qc ?? {}),
    // The pin is checked by the pin probe and by the real acceptance. Here it is stated,
    // so the orchestration can be exercised on a machine without the pinned checkout.
    pin_verifier: async () => ({
      ok: true,
      reason: "the pin was checked elsewhere",
      checked: [],
      missing: [],
      mismatched: [],
      upstream_root: source,
      observed_sha: RENDER_PIN.upstream_sha,
      expected_sha: RENDER_PIN.upstream_sha,
      worker_sha256: RENDER_PIN.worker_sha256,
    }),
  });

  return {
    service,
    closure,
    packages,
    released: () => released,
    commits,
    requests: () => ({
      project_id: closure.project_id,
      job_id: "job_media_01",
      snapshot_id: closure.snapshot_id,
      source_digest: closure.source_digest,
      render_spec: spec(),
      execution: {
        run_id: "run_media_01",
        plan_version: 1,
        step_id: "delivery.package",
        attempt: 1,
        input_digest: closure.source_digest,
        run_scope_digest: "0".repeat(64),
        authorization_id: "auth_media_01",
      },
      attempt: 1,
      qc_dispositions: [],
      required_supplements: ["rights"],
      signal: undefined,
    }),
  };
}

it("still reports reconciliation when the isolation of an unsettled render fails", async () => {
  const built = await faultHarness({ label: "unsettled-render", renderer: unsettledRenderer });

  const outcome = await built.service.render(built.requests());

  // The isolation really was attempted and really did fail.
  expect(built.packages.isolated.length).toBeGreaterThan(0);
  expect(built.packages.isolated.every((address) => address === null)).toBe(true);
  // And that must not become the answer.
  expect(outcome.requires_reconciliation).toBe(true);
  expect(outcome.state).toBe("failed");
  expect(outcome.failure?.code).toBe("RENDER_CANCELLED");
  // The attempt stays claimed: the same step may not be dispatched again.
  expect(built.released()).toBe(0);
  expect(built.commits).toHaveLength(0);
  expect(outcome.manifest).toBeNull();
}, 120_000);

it("still blocks the job when the isolation of an unsettled quality control tool fails", async () => {
  const built = await faultHarness({
    label: "unsettled-qc",
    renderer: () => writingRenderer(),
    qc: { probe: { group_settled: false } },
    fault_boundary: "encode_finished",
  });

  const outcome = await built.service.render(built.requests());

  expect(built.packages.isolated.length).toBeGreaterThan(0);
  expect(built.packages.isolated.every((address) => address === null)).toBe(true);
  // A quality control process that may still be writing is a block that needs
  // reconciliation, never an ordinary failure and never a publication.
  expect(outcome.requires_reconciliation).toBe(true);
  expect(outcome.state).toBe("blocked");
  expect(outcome.manifest).toBeNull();
  expect(built.released()).toBe(0);
  expect(built.commits).toHaveLength(0);
}, 120_000);
