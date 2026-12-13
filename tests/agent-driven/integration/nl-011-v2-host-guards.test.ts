/**
 * NL-011 · the isolated v2 Host driver · the guards.
 *
 * The driver may only start a round that is safe to start, and every refusal it makes is
 * a decision about facts: a pinned local runner, an isolated root that owns everything
 * the round writes, a catalog fixture that is the one it says it is, a port nobody is
 * using, a source whose bytes an independent acceptance has frozen, and a sheet that was
 * read strictly.
 *
 * These are the controls of those decisions. Each case is a control: a green case shows
 * the rule accepts the honest shape, and its red twin shows the rule rejects the shape
 * the round has to rule out — a missing runner shim, a PATH that would answer with a real
 * provider, a root that was escaped, a drifted fixture, a trusted secret in the evidence,
 * an execute check that has not passed. A rule that cannot fail proves nothing, so each
 * negative control states the exact reason it expects, and a case that fails for a
 * different reason is a failure of this test, not a pass.
 *
 * The last case is the one that keeps the two ends together: the preparation writes the
 * sheet and the driver reads it, and the case proves that what one writes the other
 * accepts — so a shape that drifted cannot reach the round as "a frozen input".
 */
import { expect, it } from "vitest";
import {
  boundedClose,
  buildSheet,
  isInside,
  isProductionRoot,
  isSha256Hex,
  judgeCatalogFixture,
  judgeDeliveryRoot,
  judgeExecutionManifest,
  judgeIsolatedLedger,
  judgePinnedFiles,
  judgePreflight,
  judgeRootContainment,
  judgeRunnerShim,
  judgeSecretScan,
  judgeSourcePin,
  readSheet,
  sanitizedPath,
  SANITIZED_PATH_TAIL,
  type AcceptanceSheet,
  type CatalogEntryFacts,
  type ExecutionManifestFacts,
  type IsolatedLedgerFacts,
  type PinnedFileFacts,
  type PreflightCheck,
  type RunnerShimFacts,
  type SheetFacts,
} from "../../../docs/execution/nl-011-queue-recovery/nl011-v2-materialize-host-guards.js";

const shim = (over: Partial<RunnerShimFacts> = {}): RunnerShimFacts => ({
  pinned_path: "/prep/bin/claude",
  pinned_sha256: "a".repeat(64),
  observed_sha256: "a".repeat(64),
  executable: true,
  resolved_on_path: "/prep/bin/claude",
  ...over,
});

const entry = (over: Partial<CatalogEntryFacts> = {}): CatalogEntryFacts => ({
  project_id: "d1-30s",
  descriptor: "/prep/repo/fixtures/d1-30s/narralens.project.json",
  descriptor_sha256: "b".repeat(64),
  exists: true,
  observed_sha256: "b".repeat(64),
  ...over,
});

const check = (over: Partial<PreflightCheck> = {}): PreflightCheck => ({
  name: "the port is free",
  ok: true,
  stage: "static",
  detail: "port 39419",
  ...over,
});

const facts = (over: Partial<SheetFacts> = {}): SheetFacts => ({
  shared_db: "/prep/runtime/host.sqlite",
  acceptance_root: "/prep/runtime",
  source_project_id: "proj_source",
  target_project_id: "proj_target",
  source_comparison_id: "cmp_1",
  replay_idempotency_key: "nl011-v2-host-replay-1",
  materialize_idempotency_key: "nl011-v2-host-materialize-1",
  proposal_id: null,
  vendor_root: "/vendor/openfilm",
  source_pin: {
    base_root: "/checkout",
    manifest_path: "/prep/execution-manifest.txt",
    manifest_sha256: "c".repeat(64),
    independently_frozen: false,
    frozen_by: null,
    candidate_id: "nl011-v2-candidate-0123456789abcdef",
    closure_root: "/prep/repo",
    closure_manifest_path: "/prep/execution-closure.txt",
    closure_manifest_sha256: "9".repeat(64),
  },
  composition: {
    catalog: [{
      project_id: "d1-30s",
      descriptor: "/prep/repo/fixtures/d1-30s/narralens.project.json",
      descriptor_sha256: "b".repeat(64),
    }],
    budget: { rows: 1, capacity: 1, source: "default" },
    local_assets: {
      source_root: "/prep/runtime/local-assets/source",
      storage_root: "/prep/runtime/local-assets/storage",
      registered: 2,
      diagnostic_media: [
        {
          display_name: "acceptance-video.mp4", kind: "video", bytes: 1024,
          sha256: "1".repeat(64), duration_frames: 90,
        },
        {
          display_name: "acceptance-narration.wav", kind: "audio", bytes: 2048,
          sha256: "2".repeat(64), duration_frames: 90,
        },
      ],
    },
    runner_shim: { path: "/prep/bin/claude", sha256: "a".repeat(64) },
    delivery_root: "/prep/runtime/deliveries",
    materialize_fix: {
      comparison_identity_sha256: "d".repeat(64),
      materialize_service_sha256: "e".repeat(64),
      expected_comparison_identity_sha256: "d".repeat(64),
      expected_materialize_service_sha256: "e".repeat(64),
    },
    ledger_sha256: "f".repeat(64),
    pre_existing_jobs: 7,
  },
  ...over,
});

it("the pinned runner shim is the only program that may answer for claude", () => {
  // GREEN: the pinned file is there, is the pinned bytes, may run, and the PATH answers
  // with that very file.
  expect(judgeRunnerShim(shim())).toEqual({ ok: true, reasons: [] });
});

it("a missing runner shim refuses the round, and the PATH is never a fallback", () => {
  // RED: the shim is not there. The round stops; it does not look for another `claude`.
  const missing = judgeRunnerShim(shim({ observed_sha256: null }));
  expect(missing.ok).toBe(false);
  expect(missing.reasons.join(" ")).toContain("the runner shim is not there");
  // RED: the file that is there is not the pinned one.
  const drifted = judgeRunnerShim(shim({ observed_sha256: "9".repeat(64) }));
  expect(drifted.ok).toBe(false);
  expect(drifted.reasons.join(" ")).toContain("the runner shim is not the pinned one");
  // RED: the pinned file may not be executed.
  const notExecutable = judgeRunnerShim(shim({ executable: false }));
  expect(notExecutable.ok).toBe(false);
  expect(notExecutable.reasons.join(" ")).toContain("the runner shim is not executable");
  // RED — the important one: the PATH would answer with a DIFFERENT program (a real
  // provider on the system). The round is refused instead of running it.
  const fallback = judgeRunnerShim(shim({ resolved_on_path: "/usr/local/bin/claude" }));
  expect(fallback.ok).toBe(false);
  expect(fallback.reasons.join(" ")).toContain("claude resolves to /usr/local/bin/claude, not to the pinned shim");
  // RED: nothing on the PATH answers for claude at all.
  const nothing = judgeRunnerShim(shim({ resolved_on_path: null }));
  expect(nothing.ok).toBe(false);
  expect(nothing.reasons.join(" ")).toContain("nothing on the PATH answers for claude");
  // RED: the sheet names no shim at all.
  const unnamed = judgeRunnerShim(shim({ pinned_path: "" }));
  expect(unnamed.ok).toBe(false);
  expect(unnamed.reasons.join(" ")).toContain("the sheet names no runner shim");
});

it("the PATH the round runs under puts the shim's own directory first", () => {
  const path = sanitizedPath("/prep/bin");
  expect(path.split(":")[0]).toBe("/prep/bin");
  expect(path.endsWith(SANITIZED_PATH_TAIL)).toBe(true);
  // The system directories are still there for ordinary tools; the runner is the shim's.
  expect(path.split(":")).toContain("/usr/bin");
});

it("a path is inside a root only when it really is", () => {
  // GREEN: the root itself and its children.
  expect(isInside("/prep/runtime", "/prep/runtime")).toBe(true);
  expect(isInside("/prep/runtime", "/prep/runtime/derived")).toBe(true);
  // RED: a shared prefix is not containment.
  expect(isInside("/prep/runtime", "/prep/runtime-other/host.sqlite")).toBe(false);
  // RED: the parent is not inside the child.
  expect(isInside("/prep/runtime/derived", "/prep/runtime")).toBe(false);
  // RED: a path that walks out of the root is not inside it.
  expect(isInside("/prep/runtime", "/prep/runtime/../elsewhere")).toBe(false);
  // RED: an empty root contains nothing.
  expect(isInside("", "/prep/runtime")).toBe(false);
});

it("every root the round writes has to be inside the root it was given", () => {
  // GREEN: both roots are inside theirs.
  expect(judgeRootContainment([
    { name: "the derived root", path: "/prep/runtime/derived", root: "/prep/runtime" },
    { name: "the evidence root", path: "/prep/evidence/v2-materialize", root: "/prep" },
  ])).toEqual({ ok: true, reasons: [] });
  // RED: a root that escaped its own root.
  const escaped = judgeRootContainment([
    { name: "the derived root", path: "/somewhere/else", root: "/prep/runtime" },
  ]);
  expect(escaped.ok).toBe(false);
  expect(escaped.reasons.join(" ")).toContain("the derived root: /somewhere/else is not inside /prep/runtime");
  // RED: a path with no root at all.
  const unrooted = judgeRootContainment([{ name: "the evidence root", path: "/prep/evidence", root: "" }]);
  expect(unrooted.ok).toBe(false);
  expect(unrooted.reasons.join(" ")).toContain("it has no root to be inside");
  // RED: a round that declares no root at all proves nothing.
  expect(judgeRootContainment([]).ok).toBe(false);
});

it("the catalog fixture is the one the sheet names, byte for byte", () => {
  // GREEN: the descriptor is there and is the pinned bytes.
  expect(judgeCatalogFixture([entry()])).toEqual({ ok: true, reasons: [] });
  // RED: the descriptor is not there.
  const missing = judgeCatalogFixture([entry({ exists: false, observed_sha256: null })]);
  expect(missing.ok).toBe(false);
  expect(missing.reasons.join(" ")).toContain("the descriptor is not there");
  // RED: the descriptor drifted.
  const drifted = judgeCatalogFixture([entry({ observed_sha256: "8".repeat(64) })]);
  expect(drifted.ok).toBe(false);
  expect(drifted.reasons.join(" ")).toContain("the descriptor is not the pinned one");
  // RED: an EMPTY catalog would let the round claim it resolved a project it never read.
  expect(judgeCatalogFixture([]).ok).toBe(false);
});

it("a trusted secret in the evidence is a failed round", () => {
  // GREEN: nothing was found.
  expect(judgeSecretScan([])).toEqual({ ok: true, reasons: [] });
  // RED: the operator secret reached a file of the evidence.
  const hit = judgeSecretScan(["/prep/evidence/v2-materialize/summary.json"]);
  expect(hit.ok).toBe(false);
  expect(hit.reasons.join(" ")).toContain("a trusted secret reached");
});

it("the preflight refuses the round, and the plan still reads the execute checks", () => {
  // GREEN: every check passed.
  expect(judgePreflight([check(), check({ name: "the source pin is frozen", stage: "execute" })], true))
    .toEqual({ ok: true, reasons: [] });
  // RED: a static check failed — the plan is not sound, and the round may not run.
  const staticFailure = judgePreflight([check({ ok: false, detail: "the runner shim is not there" })], false);
  expect(staticFailure.ok).toBe(false);
  expect(staticFailure.reasons.join(" ")).toContain("the runner shim is not there");
  // RED: an execute check that has not passed refuses the round when it would run.
  const executeFailure = judgePreflight(
    [check(), check({ name: "the source pin is frozen", stage: "execute", ok: false, detail: "independently_frozen=false" })],
    true,
  );
  expect(executeFailure.ok).toBe(false);
  expect(executeFailure.reasons.join(" ")).toContain("independently_frozen=false");
  // The same execute check does NOT refuse the PLAN: the plan exists so that the
  // execute checks can be read.
  expect(judgePreflight(
    [check(), check({ name: "the source pin is frozen", stage: "execute", ok: false, detail: "independently_frozen=false" })],
    false,
  ).ok).toBe(true);
});

it("the cleanup is bounded: a close that never settles is a fact, not a hang", async () => {
  // GREEN: the close settles in time.
  expect(await boundedClose(async () => undefined, 1_000)).toBe(true);
  // RED: the close never settles — the round reports that it did not, and it does not wait.
  const stuck = await boundedClose(() => new Promise<void>(() => undefined), 20);
  expect(stuck).toBe(false);
  // RED: a close that throws is not a closed Host.
  expect(await boundedClose(async () => { throw new Error("boom"); }, 1_000)).toBe(false);
});

it("the sheet is read strictly: a field that is missing stops the round", () => {
  // GREEN: the sheet the preparation writes is the sheet the driver accepts.
  const built = buildSheet(facts());
  const read = readSheet(JSON.parse(JSON.stringify(built)));
  expect(read.errors).toEqual([]);
  expect(read.sheet?.shared_db).toBe("/prep/runtime/host.sqlite");
  // RED: the composition is missing — the round would not know its own catalog, budget,
  // runner and fix bytes.
  const { composition: _composition, ...withoutComposition } = built as unknown as Record<string, unknown>;
  const noComposition = readSheet(withoutComposition);
  expect(noComposition.sheet).toBeUndefined();
  expect(noComposition.errors.join(" ")).toContain("FIELD_INVALID:composition");
  // RED: the source pin is missing — nothing says the bytes were frozen.
  const { source_pin: _pin, ...withoutPin } = built as unknown as Record<string, unknown>;
  const noPin = readSheet(withoutPin);
  expect(noPin.sheet).toBeUndefined();
  expect(noPin.errors.join(" ")).toContain("FIELD_INVALID:source_pin");
  // RED: the format is another format.
  const wrongFormat = readSheet({ ...built, format: "narralens.nl011-v2-acceptance-inputs@2" });
  expect(wrongFormat.sheet).toBeUndefined();
  expect(wrongFormat.errors.join(" ")).toContain("FIELD_INVALID:format");
  // RED: a required path is empty.
  const emptyPath = readSheet({ ...built, shared_db: "" });
  expect(emptyPath.sheet).toBeUndefined();
  expect(emptyPath.errors.join(" ")).toContain("FIELD_INVALID:shared_db");
  // RED: the value is not an object at all.
  expect(readSheet(null).sheet).toBeUndefined();
  expect(readSheet([]).sheet).toBeUndefined();
});

it("the writer of the sheet and the reader of the sheet cannot drift apart", () => {
  // The preparation builds the sheet; the driver reads it. The case is that a sheet
  // built by the preparation is accepted by the driver — a shape that drifted would
  // refuse the round before anything is started, which is a refusal, not a round.
  const built = buildSheet(facts());
  const read = readSheet(built);
  expect(read.errors).toEqual([]);
  expect(read.sheet?.composition.catalog.length).toBe(1);
  expect(read.sheet?.composition.pre_existing_jobs).toBe(7);
  expect(read.sheet?.source_pin.independently_frozen).toBe(false);
  expect(read.sheet?.source_pin.manifest_path).toBe("/prep/execution-manifest.txt");
  expect(read.sheet?.composition.delivery_root).toBe("/prep/runtime/deliveries");
  // And the frozen bytes of the composition are the ones the sheet carries: the classic
  // fix is observed against what round E froze, not against itself.
  const sheet = read.sheet as AcceptanceSheet;
  expect(sheet.composition.materialize_fix.comparison_identity_sha256)
    .toBe(sheet.composition.materialize_fix.expected_comparison_identity_sha256);
  expect(sheet.composition.materialize_fix.materialize_service_sha256)
    .toBe(sheet.composition.materialize_fix.expected_materialize_service_sha256);
});

it("the sheet names the diagnostic material the round registers, and it names it strictly", () => {
  // GREEN: the sheet the preparation writes names a picture and a narration.
  const built = buildSheet(facts());
  const read = readSheet(built);
  expect(read.errors).toEqual([]);
  expect(read.sheet?.composition.local_assets.diagnostic_media.length).toBe(2);
  expect(read.sheet?.composition.local_assets.diagnostic_media.map((entry) => entry.kind).sort())
    .toEqual(["audio", "video"]);
  // RED: no diagnostic material at all — the created-task chain would name no picture and
  // the preview would have no narration to speak.
  const noMedia = readSheet({
    ...built,
    composition: { ...built.composition, local_assets: { ...built.composition.local_assets, diagnostic_media: [] } },
  });
  expect(noMedia.sheet).toBeUndefined();
  expect(noMedia.errors.join(" ")).toContain("FIELD_INVALID:composition.local_assets.diagnostic_media");
  // RED: a picture without a narration.
  const pictureOnly = readSheet({
    ...built,
    composition: {
      ...built.composition,
      local_assets: {
        ...built.composition.local_assets,
        diagnostic_media: built.composition.local_assets.diagnostic_media.filter((entry) => entry.kind === "video"),
      },
    },
  });
  expect(pictureOnly.sheet).toBeUndefined();
  expect(pictureOnly.errors.join(" ")).toContain("FIELD_INVALID:composition.local_assets.diagnostic_media.audio");
  // RED: a file whose digest is not a digest — the sheet would pin nothing.
  const badDigest = readSheet({
    ...built,
    composition: {
      ...built.composition,
      local_assets: {
        ...built.composition.local_assets,
        diagnostic_media: built.composition.local_assets.diagnostic_media.map((entry) => ({ ...entry, sha256: "not-a-digest" })),
      },
    },
  });
  expect(badDigest.sheet).toBeUndefined();
  expect(badDigest.errors.join(" ")).toContain("FIELD_INVALID:composition.local_assets.diagnostic_media.sha256");
  // RED: a file that measures no frames — there would be nothing to show.
  const noFrames = readSheet({
    ...built,
    composition: {
      ...built.composition,
      local_assets: {
        ...built.composition.local_assets,
        diagnostic_media: built.composition.local_assets.diagnostic_media.map((entry) => ({ ...entry, duration_frames: 0 })),
      },
    },
  });
  expect(noFrames.sheet).toBeUndefined();
  expect(noFrames.errors.join(" ")).toContain("FIELD_INVALID:composition.local_assets.diagnostic_media.duration_frames");
});

it("the sheet without the execution manifest or the delivery root is refused", () => {
  const built = buildSheet(facts());
  // RED: no manifest path — the driver could not verify the source it was built from.
  const noManifestPath = readSheet({
    ...built,
    source_pin: { ...built.source_pin, manifest_path: undefined },
  });
  expect(noManifestPath.sheet).toBeUndefined();
  expect(noManifestPath.errors.join(" ")).toContain("FIELD_INVALID:source_pin.manifest_path");
  // RED: no manifest digest.
  const noManifestSha = readSheet({
    ...built,
    source_pin: { ...built.source_pin, manifest_sha256: undefined },
  });
  expect(noManifestSha.sheet).toBeUndefined();
  expect(noManifestSha.errors.join(" ")).toContain("FIELD_INVALID:source_pin.manifest_sha256");
  // RED: no delivery root — the round would take the delivery root of whatever the
  // environment happened to carry.
  const noDelivery = readSheet({
    ...built,
    composition: { ...built.composition, delivery_root: undefined },
  });
  expect(noDelivery.sheet).toBeUndefined();
  expect(noDelivery.errors.join(" ")).toContain("FIELD_INVALID:composition.delivery_root");
  // RED: no ledger digest — the isolated ledger could not be told from the formal one.
  const noLedger = readSheet({
    ...built,
    composition: { ...built.composition, ledger_sha256: undefined },
  });
  expect(noLedger.sheet).toBeUndefined();
  expect(noLedger.errors.join(" ")).toContain("FIELD_INVALID:composition.ledger_sha256");
});

it("a digest is a digest: an empty one, a false one and a placeholder are not sha256", () => {
  expect(isSha256Hex("a".repeat(64))).toBe(true);
  expect(isSha256Hex("")).toBe(false);
  expect(isSha256Hex("false")).toBe(false);
  expect(isSha256Hex("0".repeat(64))).toBe(true);
  expect(isSha256Hex("A".repeat(64))).toBe(false);
  expect(isSha256Hex("a".repeat(63))).toBe(false);
  expect(isSha256Hex(undefined)).toBe(false);
});

it("the pinned files are verified from their ACTUAL bytes, not against the sheet", () => {
  const file = (over: Partial<PinnedFileFacts> = {}): PinnedFileFacts => ({
    name: "src/host/materialize/materialize-service.ts",
    path: "/checkout/src/host/materialize/materialize-service.ts",
    pinned_sha256: "1".repeat(64),
    observed_sha256: "1".repeat(64),
    ...over,
  });
  // GREEN: the file is there and is the pinned bytes.
  expect(judgePinnedFiles([file()])).toEqual({ ok: true, reasons: [] });
  // RED: the file is not there.
  const missing = judgePinnedFiles([file({ observed_sha256: null })]);
  expect(missing.ok).toBe(false);
  expect(missing.reasons.join(" ")).toContain("the file is not there");
  // RED: the bytes drifted.
  const drifted = judgePinnedFiles([file({ observed_sha256: "2".repeat(64) })]);
  expect(drifted.ok).toBe(false);
  expect(drifted.reasons.join(" ")).toContain("not the pinned ones");
  // RED — the important one: the PIN itself is empty. A sheet that pins nothing would
  // compare nothing with nothing and pass.
  const emptyPin = judgePinnedFiles([file({ pinned_sha256: "" })]);
  expect(emptyPin.ok).toBe(false);
  expect(emptyPin.reasons.join(" ")).toContain("the pinned digest is not a sha256");
  // RED: the pin says "false".
  expect(judgePinnedFiles([file({ pinned_sha256: "false" })]).ok).toBe(false);
  // RED: a round that pins no file at all.
  expect(judgePinnedFiles([]).ok).toBe(false);
});

it("the isolated ledger is the pinned copy, inside an isolated root", () => {
  const ledger = (over: Partial<IsolatedLedgerFacts> = {}): IsolatedLedgerFacts => ({
    path: "/prep/runtime/host.sqlite",
    pinned_sha256: "3".repeat(64),
    observed_sha256: "3".repeat(64),
    inside_acceptance_root: true,
    acceptance_root_is_production: false,
    ...over,
  });
  // GREEN: the copy, inside the isolated root.
  expect(judgeIsolatedLedger(ledger())).toEqual({ ok: true, reasons: [] });
  // RED: the ledger is not the pinned copy.
  const drifted = judgeIsolatedLedger(ledger({ observed_sha256: "4".repeat(64) }));
  expect(drifted.ok).toBe(false);
  expect(drifted.reasons.join(" ")).toContain("not the pinned copy");
  // RED: the ledger is not there.
  expect(judgeIsolatedLedger(ledger({ observed_sha256: null })).ok).toBe(false);
  // RED: the pinned digest is not a digest.
  expect(judgeIsolatedLedger(ledger({ pinned_sha256: "" })).ok).toBe(false);
  // RED: the ledger is outside the acceptance root.
  expect(judgeIsolatedLedger(ledger({ inside_acceptance_root: false })).ok).toBe(false);
  // RED — the important one: the acceptance root IS a production root. A root named
  // `var/` would be the formal database and delivery area whatever the sheet calls it.
  const production = judgeIsolatedLedger(ledger({ acceptance_root_is_production: true }));
  expect(production.ok).toBe(false);
  expect(production.reasons.join(" ")).toContain("acceptance root is a production root");
});

it("a production root is recognised in both directions", () => {
  const production = ["/checkout", "/checkout/var"];
  // GREEN: a root of another tree.
  expect(isProductionRoot("/prep/runtime", production)).toBe(false);
  // RED: the acceptance root IS the checkout.
  expect(isProductionRoot("/checkout", production)).toBe(true);
  // RED: the acceptance root is INSIDE the production var/ — the formal ledger's home.
  expect(isProductionRoot("/checkout/var/round", production)).toBe(true);
  // RED: the acceptance root CONTAINS a production root.
  expect(isProductionRoot("/checkout/var", production)).toBe(true);
  // A root that only shares a prefix is not a production root.
  expect(isProductionRoot("/checkout-other", production)).toBe(false);
});

it("the execution manifest is the pinned file AND carries the digests the round needs", () => {
  const manifest = (over: Partial<ExecutionManifestFacts> = {}): ExecutionManifestFacts => ({
    path: "/prep/execution-manifest.txt",
    pinned_sha256: "5".repeat(64),
    observed_sha256: "5".repeat(64),
    entries: [{ path: "src/host/materialize/materialize-service.ts", size: 10, sha256: "6".repeat(64) }],
    required: [{ path: "src/host/materialize/materialize-service.ts", sha256: "6".repeat(64) }],
    ...over,
  });
  // GREEN: the pinned manifest, carrying the digest the round depends on.
  expect(judgeExecutionManifest(manifest())).toEqual({ ok: true, reasons: [] });
  // RED: the manifest file was swapped after the preparation.
  const swapped = judgeExecutionManifest(manifest({ observed_sha256: "7".repeat(64) }));
  expect(swapped.ok).toBe(false);
  expect(swapped.reasons.join(" ")).toContain("not the pinned one");
  // RED: the manifest is not there.
  expect(judgeExecutionManifest(manifest({ observed_sha256: null })).ok).toBe(false);
  // RED: the pinned digest is not a digest.
  expect(judgeExecutionManifest(manifest({ pinned_sha256: "" })).ok).toBe(false);
  // RED: the manifest does not list the file the round depends on.
  const missingEntry = judgeExecutionManifest(manifest({ entries: [] }));
  expect(missingEntry.ok).toBe(false);
  expect(missingEntry.reasons.join(" ")).toContain("does not list");
  // RED: the manifest carries the WRONG digest for that file — a list of something else.
  const wrongDigest = judgeExecutionManifest(manifest({
    entries: [{ path: "src/host/materialize/materialize-service.ts", size: 10, sha256: "8".repeat(64) }],
  }));
  expect(wrongDigest.ok).toBe(false);
  expect(wrongDigest.reasons.join(" ")).toContain("the execution manifest carries");
});

it("the delivery root is the round's own, and a leftover configuration is a decidable failure", () => {
  // GREEN: the sheet names a root inside the acceptance root and nothing is configured.
  expect(judgeDeliveryRoot({
    configured: null,
    effective: "/prep/runtime/deliveries",
    acceptance_root: "/prep/runtime",
    inside_acceptance_root: true,
  })).toEqual({ ok: true, reasons: [] });
  // GREEN: a configuration that points INSIDE the isolated root is harmless — the round
  // uses the sheet's root either way.
  expect(judgeDeliveryRoot({
    configured: "/prep/runtime/deliveries",
    effective: "/prep/runtime/deliveries",
    acceptance_root: "/prep/runtime",
    inside_acceptance_root: true,
  }).ok).toBe(true);
  // RED: a leftover configuration points at the formal delivery root.
  const leftover = judgeDeliveryRoot({
    configured: "/home/administrator/.local/state/narralens-v1-personal-film-001",
    effective: "/prep/runtime/deliveries",
    acceptance_root: "/prep/runtime",
    inside_acceptance_root: true,
  });
  expect(leftover.ok).toBe(false);
  expect(leftover.reasons.join(" ")).toContain("leftover delivery configuration");
  // RED: the effective root is outside the acceptance root.
  expect(judgeDeliveryRoot({
    configured: null,
    effective: "/somewhere/else",
    acceptance_root: "/prep/runtime",
    inside_acceptance_root: false,
  }).ok).toBe(false);
});

it("the source pin carries a freeze, and the freeze names who signed it", () => {
  // RED: nobody froze the bytes. The round may not write against an unfrozen source.
  const unfrozen = judgeSourcePin({
    base_root: "/checkout",
    manifest_sha256: "9".repeat(64),
    independently_frozen: false,
    frozen_by: null,
  });
  expect(unfrozen.ok).toBe(false);
  expect(unfrozen.reasons.join(" ")).toContain("not frozen by an independent acceptance");
  // RED: a freeze that names nobody is not a freeze.
  expect(judgeSourcePin({
    base_root: "/checkout",
    manifest_sha256: "9".repeat(64),
    independently_frozen: true,
    frozen_by: null,
  }).ok).toBe(false);
  // RED: the manifest digest is not a digest.
  expect(judgeSourcePin({
    base_root: "/checkout",
    manifest_sha256: "",
    independently_frozen: true,
    frozen_by: "an independent acceptance",
  }).ok).toBe(false);
  // GREEN: a freeze that names who signed it.
  expect(judgeSourcePin({
    base_root: "/checkout",
    manifest_sha256: "9".repeat(64),
    independently_frozen: true,
    frozen_by: "an independent acceptance",
  })).toEqual({ ok: true, reasons: [] });
});
