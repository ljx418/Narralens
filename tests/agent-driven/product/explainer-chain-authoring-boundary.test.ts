/**
 * D-02, round 7 — the boundary rules of the chain scene's authoring completion.
 *
 * The completion is the one place where a published storyboard may be changed, so it is also
 * the one place where a change may go wrong. These are the rules that keep it honest:
 *
 *   - the completion is an exception. A board it may not complete is published byte for byte
 *     as its author wrote it, and the reason never reaches the receipt — it lands in the
 *     Host's own diagnostics;
 *   - a board may only be completed when it is legal in BOTH readings: the closed wire
 *     validator of the contract and the semantic checker of the scene compiler. The input
 *     and the produced board are both checked, because the publication path checks the wire
 *     of the result only, and it does so after the completion has already run;
 *   - the capacity is the contract's: the produced scene goes through the production wire
 *     validator, so a board that is already at the limit is published as it came in rather
 *     than pushed over the contract;
 *   - the label enters with the group of the layer the author selected and is emphasised in
 *     the author's OWN window — the frames the author pointed at. A group id says which
 *     node, never when.
 *
 * The scene under test is the real NL-004 chain scene; every other scene, shot and cue of the
 * real board is the archived one.
 */
import { describe, expect, it } from "vitest";
import { CreativeService } from "../../../src/host/creative/creative-service.js";
import { canonicalDigest } from "../../../src/host/creative/digest.js";
import { HostDiagnostics } from "../../../src/host/host-diagnostics.js";
import { checkExplainerScenes, compileExplainerScene } from "../../../src/host/render/explainer-scene-compiler.js";
import {
  authorChainNodeLabels,
  CHAIN_ARGUMENT_LABEL_ROLE,
} from "../../../src/host/render/explainer-chain-authoring.js";
import { validateAgentDefinition } from "../../../src/contracts/agent-driven-validator.js";
import type { ExplainerReveal, ExplainerScene, Storyboard } from "../../../src/contracts/agent-driven-types.js";
import { MemoryProductRepository } from "./support/memory-repository.js";
import { meta, RELAY_CALLER } from "./support/fixtures.js";
import { NL004_CHAIN_SCENE, NL004_CHAIN_SCENE_ID, NL004_FRAGMENT_BOARD } from "../fixtures/nl004-causal-storyboard-fragment.js";

/** The layer of the real chain scene that carries the source-owned diagram. */
const ART_LAYER_ID = "art";
/** The source's own group of the node the argument is about. */
const ARGUMENT_GROUP_ID = "node-production";

/**
 * A board with the chain scene as its author wrote it.
 *
 * `fillers` adds legal layers with their own show step, `layerHighlights` adds layer-level
 * highlights on them (those are not selections of the completion), and `authorHighlight` is
 * the author's own group-level highlight — the one selection.
 */
function boardWith(spec: {
  readonly fillers?: number;
  readonly layerHighlights?: number;
  readonly authorHighlight?: { readonly start_frame: number; readonly end_frame: number } | null;
  readonly duplicateGroupLayer?: boolean;
}): Storyboard {
  const board = structuredClone(NL004_FRAGMENT_BOARD) as Storyboard;
  const scene = board.explainer_scenes!.find((entry) => entry.scene_id === NL004_CHAIN_SCENE_ID)!;
  const steps: ExplainerReveal[] = structuredClone(scene.reveal_steps ?? []);
  const fillers = spec.fillers ?? 0;
  const fillerLayers: unknown[] = [];
  const fillerShows: ExplainerReveal[] = [];
  const fillerHighlights: ExplainerReveal[] = [];
  for (let index = 0; index < fillers; index += 1) {
    const layerId = `filler-${String(index + 1).padStart(2, "0")}`;
    fillerLayers.push({
      layer_id: layerId,
      claim_ids: ["claim"],
      primitives: [{ kind: "rect", x: 0, y: 0, width: 100, height: 100, fill: "#101010" }],
    });
    fillerShows.push({ action: "show", layer_id: layerId, start_frame: 0, end_frame: 1 });
    fillerHighlights.push({ action: "highlight", layer_id: layerId, start_frame: 132, end_frame: 232 });
  }
  steps.unshift(...fillerShows);
  scene.layers.push(...(fillerLayers as never[]));

  if (spec.duplicateGroupLayer === true) {
    const art = scene.layers.find((layer) => layer.layer_id === ART_LAYER_ID);
    const embed = art?.primitives.find((primitive) => primitive.kind === "svg_group");
    const source = scene.sources[0]!;
    if (embed === undefined || embed.kind !== "svg_group") throw new Error("the archived art layer carries no embed");
    scene.sources.push({ ...source, source_id: "source-2" });
    scene.layers.push({
      layer_id: "art-copy",
      claim_ids: ["claim"],
      primitives: [
        { ...structuredClone(embed), source_ref: "source-2", reveal_group_ids: [ARGUMENT_GROUP_ID] },
      ],
    });
    scene.claims = scene.claims.map((claim) =>
      claim.claim_id === "claim" ? { ...claim, source_ids: [...claim.source_ids, "source-2"] } : claim,
    );
    steps.unshift({ action: "show", layer_id: "art-copy", start_frame: 0, end_frame: 1 });
    steps.splice(steps.findIndex((step) => step.start_frame >= 150), 0, {
      action: "show",
      layer_id: "art-copy",
      group_id: ARGUMENT_GROUP_ID,
      start_frame: 150,
      end_frame: 175,
    });
  }

  const authorHighlight = spec.authorHighlight ?? null;
  if (authorHighlight !== null) {
    const step: ExplainerReveal = {
      action: "highlight",
      layer_id: ART_LAYER_ID,
      group_id: ARGUMENT_GROUP_ID,
      start_frame: authorHighlight.start_frame,
      end_frame: authorHighlight.end_frame,
    };
    const at = steps.findIndex((entry) => entry.start_frame > authorHighlight.start_frame);
    steps.splice(at < 0 ? steps.length : at, 0, step);
  }
  const layerHighlights = spec.layerHighlights ?? 0;
  if (layerHighlights > 0) {
    const at = steps.findIndex((step) => step.start_frame > 132);
    steps.splice(at < 0 ? steps.length : at, 0, ...fillerHighlights.slice(0, layerHighlights));
  }
  scene.reveal_steps = steps;
  return board;
}

/** The chain scene of a board. */
function sceneOf(board: Storyboard): ExplainerScene {
  return board.explainer_scenes!.find((scene) => scene.scene_id === NL004_CHAIN_SCENE_ID)!;
}

describe("a board that is already at the contract's capacity", () => {
  it("is published as it came in when the completion would push it over the limit", () => {
    const board = boardWith({ fillers: 21, authorHighlight: { start_frame: 132, end_frame: 232 } });
    expect(sceneOf(board).layers).toHaveLength(24);
    const result = authorChainNodeLabels(board);
    expect(result.outcome).toBe("as_is");
    expect(result.skipped).toEqual([
      { scene_id: NL004_CHAIN_SCENE_ID, reason: "CHAIN_LABEL_NO_CAPACITY" },
    ]);
    expect(result.board).toBe(board);
    expect(canonicalDigest(result.board)).toBe(canonicalDigest(board));
  });

  it("is published as it came in when the completion would push the reveal steps over", () => {
    const board = boardWith({
      fillers: 21,
      layerHighlights: 17,
      authorHighlight: { start_frame: 132, end_frame: 232 },
    });
    expect(sceneOf(board).reveal_steps).toHaveLength(47);
    const result = authorChainNodeLabels(board);
    expect(result.skipped).toEqual([
      { scene_id: NL004_CHAIN_SCENE_ID, reason: "CHAIN_LABEL_NO_CAPACITY" },
    ]);
    expect(canonicalDigest(result.board)).toBe(canonicalDigest(board));
  });

  it("is completed when the completion lands exactly on the limit", () => {
    const board = boardWith({ fillers: 20, authorHighlight: { start_frame: 132, end_frame: 232 } });
    expect(sceneOf(board).layers).toHaveLength(23);
    const result = authorChainNodeLabels(board);
    expect(result.outcome).toBe("enhance");
    expect(sceneOf(result.board).layers).toHaveLength(24);
    // The produced scene goes through the production wire validator, so the limit is the
    // contract's and not a number written into the completion.
    expect(() => validateAgentDefinition("ExplainerScene", sceneOf(result.board))).not.toThrow();
    expect(() => checkExplainerScenes(result.board)).not.toThrow();
  });

  it("is completed when the completion lands exactly on the limit of the reveal steps", () => {
    const board = boardWith({
      fillers: 20,
      layerHighlights: 17,
      authorHighlight: { start_frame: 132, end_frame: 232 },
    });
    expect(sceneOf(board).reveal_steps).toHaveLength(46);
    const result = authorChainNodeLabels(board);
    expect(result.outcome).toBe("enhance");
    expect(sceneOf(result.board).reveal_steps).toHaveLength(48);
    expect(() => validateAgentDefinition("ExplainerScene", sceneOf(result.board))).not.toThrow();
    expect(() => checkExplainerScenes(result.board)).not.toThrow();
  });
});

describe("a board that is not legal in the semantic reading", () => {
  it("is published as it came in", () => {
    // The same node is pointed at twice: a target may be highlighted only once, so the
    // board's own plan is already illegal.
    const board = boardWith({ authorHighlight: { start_frame: 132, end_frame: 232 } });
    const scene = sceneOf(board);
    const steps = scene.reveal_steps.map((step) => ({ ...step }));
    const second: ExplainerReveal = {
      action: "highlight",
      layer_id: ART_LAYER_ID,
      group_id: ARGUMENT_GROUP_ID,
      start_frame: 172,
      end_frame: 242,
    };
    const at = steps.findIndex((step) => step.start_frame > second.start_frame);
    steps.splice(at < 0 ? steps.length : at, 0, second);
    const illegal: Storyboard = {
      ...board,
      explainer_scenes: board.explainer_scenes!.map((entry) =>
        entry.scene_id === NL004_CHAIN_SCENE_ID ? { ...scene, reveal_steps: steps } : entry,
      ),
    };
    expect(() => checkExplainerScenes(illegal)).toThrow();
    const result = authorChainNodeLabels(illegal);
    expect(result.outcome).toBe("as_is");
    expect(result.skipped).toEqual([
      { scene_id: NL004_CHAIN_SCENE_ID, reason: "CHAIN_LABEL_INPUT_NOT_SEMANTICALLY_VALID" },
    ]);
    expect(canonicalDigest(result.board)).toBe(canonicalDigest(illegal));
  });
});

describe("a group that more than one layer carries", () => {
  it("is not completed, because the entrance would come from a layer the author never pointed at", () => {
    const board = boardWith({
      duplicateGroupLayer: true,
      authorHighlight: { start_frame: 215, end_frame: 240 },
    });
    const result = authorChainNodeLabels(board);
    expect(result.outcome).toBe("as_is");
    expect(result.skipped).toEqual([
      { scene_id: NL004_CHAIN_SCENE_ID, reason: "CHAIN_LABEL_GROUP_NOT_IN_SELECTED_LAYER" },
    ]);
    expect(canonicalDigest(result.board)).toBe(canonicalDigest(board));
  });
});

describe("the author's own window", () => {
  const board = boardWith({ authorHighlight: { start_frame: 215, end_frame: 240 } });
  const result = authorChainNodeLabels(board);
  const steps = sceneOf(result.board).reveal_steps;

  it("is the window the label is emphasised in", () => {
    const labelHighlight = steps.find(
      (step) => step.layer_id === CHAIN_ARGUMENT_LABEL_ROLE && step.action === "highlight",
    )!;
    const authorHighlight = steps.find(
      (step) =>
        step.action === "highlight" && step.layer_id === ART_LAYER_ID && step.group_id === ARGUMENT_GROUP_ID,
    )!;
    expect(labelHighlight).toMatchObject({ start_frame: 215, end_frame: 240 });
    expect(authorHighlight).toMatchObject({ start_frame: 215, end_frame: 240 });
  });

  it("binds the entrance to the group of the layer the author selected", () => {
    const labelShow = steps.find(
      (step) => step.layer_id === CHAIN_ARGUMENT_LABEL_ROLE && step.action === "show",
    )!;
    expect(labelShow).toMatchObject({ start_frame: 107, end_frame: 132 });
  });

  it("leaves no highlight at all before the author's own window", () => {
    // No step of the plan highlights anything between the group's entrance and the frame the
    // author pointed at: nothing on the page is dimmed before the author says anything.
    const early = steps.filter(
      (step) => step.action === "highlight" && step.start_frame < 215,
    );
    expect(early).toEqual([]);
  });

  it("keeps the author's own group-level highlight the last one, so it is the focus", () => {
    const highlights = steps.filter((step) => step.action === "highlight");
    expect(highlights.at(-1)).toMatchObject({
      layer_id: ART_LAYER_ID,
      group_id: ARGUMENT_GROUP_ID,
    });
    // The label's own highlight is a layer-level one; it must never be the last active one,
    // or the page would dim the whole diagram instead of focusing the author's node.
    expect(highlights.some((step) => step.layer_id === CHAIN_ARGUMENT_LABEL_ROLE)).toBe(true);
    expect(highlights.at(-1)!.layer_id).not.toBe(CHAIN_ARGUMENT_LABEL_ROLE);
  });

  it("is the plan the compiled page carries", () => {
    const page = compileExplainerScene(sceneOf(result.board), 1920, 1080);
    const spec = JSON.parse(/const spec=(\{.*?\});const root=/s.exec(page)![1]!) as {
      reveal_steps: ExplainerReveal[];
    };
    expect(canonicalDigest(spec.reveal_steps)).toBe(canonicalDigest(steps));
  });
});

describe("the publication path", () => {
  it("publishes the completed board and keeps the reason out of the receipt", async () => {
    const repository = new MemoryProductRepository();
    const diagnostics = new HostDiagnostics();
    const service = new CreativeService({ repository, diagnostics });
    const board = boardWith({ authorHighlight: { start_frame: 215, end_frame: 240 } });
    const artifact = await service.putArtifact(
      {
        meta: meta("boundary-1"),
        project_id: "project-boundary",
        artifact_id: null,
        base_version: 0,
        input_digest: "a".repeat(64),
        content: board as never,
        input_refs: [],
      },
      RELAY_CALLER,
    );
    // The published board is the completed one.
    expect(canonicalDigest(artifact.content)).not.toBe(canonicalDigest(board));
    expect(artifact.ref.version).toBe(1);
    // The reason of a completion that did not run is a Host-internal diagnostic.
    expect(diagnostics.recent()).toEqual([]);
  });

  it("publishes a board the completion refused byte for byte, and records why in the diagnostics", async () => {
    const repository = new MemoryProductRepository();
    const diagnostics = new HostDiagnostics();
    const service = new CreativeService({ repository, diagnostics });
    const board = boardWith({ fillers: 21, authorHighlight: { start_frame: 132, end_frame: 232 } });
    const artifact = await service.putArtifact(
      {
        meta: meta("boundary-2"),
        project_id: "project-boundary",
        artifact_id: null,
        base_version: 0,
        input_digest: "b".repeat(64),
        content: board as never,
        input_refs: [],
      },
      RELAY_CALLER,
    );
    // Published exactly as the author wrote it.
    expect(canonicalDigest(artifact.content)).toBe(canonicalDigest(board));
    // The reason reaches the Host's diagnostics and nothing else.
    const entries = diagnostics.recent();
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      stage: "creative.artifact.authoring",
      kind: "ChainAuthoringSkip",
      correlation_id: "corr-1",
    });
    expect(entries[0]!.context).toEqual({
      scene_id: NL004_CHAIN_SCENE_ID,
      reason: "CHAIN_LABEL_NO_CAPACITY",
    });
    expect(JSON.stringify(artifact)).not.toContain("CHAIN_LABEL_NO_CAPACITY");
  });

  it("publishes the completed board again as it came in", async () => {
    const repository = new MemoryProductRepository();
    const diagnostics = new HostDiagnostics();
    const service = new CreativeService({ repository, diagnostics });
    const board = boardWith({ authorHighlight: { start_frame: 215, end_frame: 240 } });
    const first = await service.putArtifact(
      {
        meta: meta("boundary-3"),
        project_id: "project-boundary",
        artifact_id: null,
        base_version: 0,
        input_digest: "c".repeat(64),
        content: board as never,
        input_refs: [],
      },
      RELAY_CALLER,
    );
    const second = await service.putArtifact(
      {
        meta: meta("boundary-4"),
        project_id: "project-boundary",
        artifact_id: null,
        base_version: 0,
        input_digest: "d".repeat(64),
        content: first.content as never,
        input_refs: [],
      },
      RELAY_CALLER,
    );
    expect(canonicalDigest(second.content)).toBe(canonicalDigest(first.content));
    expect(diagnostics.recent()[0]).toMatchObject({
      kind: "ChainAuthoringSkip",
      context: { scene_id: NL004_CHAIN_SCENE_ID, reason: "CHAIN_LABEL_LAYER_ALREADY_AUTHORED" },
    });
  });

  it("replays the same request without publishing a second version", async () => {
    const repository = new MemoryProductRepository();
    const service = new CreativeService({ repository, diagnostics: new HostDiagnostics() });
    const board = boardWith({ authorHighlight: { start_frame: 215, end_frame: 240 } });
    const request = {
      meta: meta("boundary-5"),
      project_id: "project-boundary",
      artifact_id: null,
      base_version: 0,
      input_digest: "e".repeat(64),
      content: board as never,
      input_refs: [],
    };
    const first = await service.putArtifact(request, RELAY_CALLER);
    const replay = await service.putArtifact(request, RELAY_CALLER);
    expect(replay.ref.id).toBe(first.ref.id);
    expect(replay.ref.version).toBe(first.ref.version);
  });
});
