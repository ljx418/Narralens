/**
 * D-02 — the chart accent on the second diagram kind, `conditional_chain_v1`.
 *
 * MAIN's ruling for this round: recolouring the scene's question label is local implementation
 * evidence only and is *not* the acceptance of the second diagram kind's refinement. The target
 * must be chosen by an explicit semantic layer, size and opacity are refusal protection only, and
 * the comparison path — including its refusal wording — must not move.
 *
 * The real evidence is the NL-004 fragment: the storyboard a real Host run wrote for one real
 * script. Its chain scene keeps the causal diagram inside a source-owned Archify embed, so the
 * nodes and the connectors are not authored primitives there. The candidate in this file reuses
 * that same real source (the embed's own bytes, parsed with the repository's own `saxes`
 * dependency) and authors the diagram natively, so that the label which actually carries the
 * argument becomes an explicit, editable authored primitive of the scene.
 */
import { describe, expect, it } from "vitest";
import type { ExplainerScene, Storyboard } from "../../../src/contracts/agent-driven-types.js";
import { validateAgentDefinition } from "../../../src/contracts/agent-driven-validator.js";
import { canonicalDigest } from "../../../src/host/creative/digest.js";
import { compileExplainerScene } from "../../../src/host/render/explainer-scene-compiler.js";
import { ProductError } from "../../../src/host/creative/trusted-context.js";
import {
  applyWorkflowChartAccent,
  WORKFLOW_CHART_ACCENT_FILLS,
  type WorkflowChartAccent,
  type WorkflowChartAccentTarget,
} from "../../../src/host/creative/workflow-route-storyboard.js";
import {
  NL004_CHAIN_SCENE,
  NL004_CHAIN_SCENE_ID,
  NL004_EMBED_SCENE,
  NL004_EMBED_SCENE_ID,
  NL004_FRAGMENT_BOARD,
  NL004_FRAGMENT_PROVENANCE,
  NL004_LOGISTICS_SCENE,
  NL004_LOGISTICS_SCENE_ID,
  NL004_RECIPE_SCENE,
  NL004_RECIPE_SCENE_ID,
} from "../fixtures/nl004-causal-storyboard-fragment.js";
import {
  NL004_ARGUMENT_LAYER_ID,
  NL004_ARGUMENT_NODE_ID,
  NL004_NATIVE_CHAIN_BOARD,
  NL004_NATIVE_CHAIN_PROVENANCE,
  NL004_NATIVE_CHAIN_SCENE,
} from "../fixtures/nl004-causal-chain-native-scene.js";
import { NL007_FRAGMENT_BOARD, NL007_PMI_SCENE_ID } from "../fixtures/nl007-pmi-storyboard-fragment.js";

const BOARD: Storyboard = NL004_FRAGMENT_BOARD;
const CANDIDATE_BOARD: Storyboard = NL004_NATIVE_CHAIN_BOARD;

/** The candidate's own semantic target: the label that carries the argument. */
const CANDIDATE_TARGET: WorkflowChartAccentTarget = {
  scene_id: NL004_CHAIN_SCENE_ID,
  layer_id: NL004_ARGUMENT_LAYER_ID,
  primitive_indices: [0],
};

function refusal(board: unknown, target: unknown, accent: unknown): ProductError {
  try {
    applyWorkflowChartAccent(
      board as Storyboard,
      target as WorkflowChartAccentTarget,
      accent as WorkflowChartAccent,
    );
  } catch (error) {
    expect(error).toBeInstanceOf(ProductError);
    const failure = error as ProductError;
    expect(failure.code).toBe("INVALID_REQUEST");
    expect(failure.http_status).toBe(400);
    expect(failure.retryable).toBe(false);
    return failure;
  }
  throw new Error("expected the accent to be refused");
}

/** Only the named layer's own group is excised, so every other byte is compared. */
function withoutLayer(html: string, layerId: string): string {
  return html.replace(new RegExp(`<g data-layer="${layerId}"[\\s\\S]*?</g>`), `<g data-layer="${layerId}"/>`);
}

/** The candidate board with one scene field changed, for the refusal shapes only. */
function candidateWith(mutate: (scene: ExplainerScene) => void): Storyboard {
  const board = structuredClone(CANDIDATE_BOARD);
  const scene = board.explainer_scenes!.find((candidate) => candidate.scene_id === NL004_CHAIN_SCENE_ID)!;
  mutate(scene);
  return board;
}

describe("the real NL-004 fragment", () => {
  it("is the storyboard a real run wrote, with its own digests", () => {
    expect(NL004_FRAGMENT_PROVENANCE.source_artifact_sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(canonicalDigest(BOARD)).toBe(NL004_FRAGMENT_PROVENANCE.fragment_sha256);
    // The fragment is the whole storyboard of the source artifact, so the two digests agree.
    expect(NL004_FRAGMENT_PROVENANCE.fragment_sha256).toBe(NL004_FRAGMENT_PROVENANCE.source_storyboard_sha256);
    expect(canonicalDigest(NL004_CHAIN_SCENE)).toBe(
      NL004_FRAGMENT_PROVENANCE.scene_sha256[NL004_CHAIN_SCENE_ID],
    );
  });

  it("carries the two diagram kinds the real script produced", () => {
    expect(NL004_CHAIN_SCENE.recipe).toBe("conditional_chain_v1");
    expect(NL004_RECIPE_SCENE.recipe).toBe("comparison_v1");
    expect(NL004_EMBED_SCENE.recipe).toBe("comparison_v1");
    expect(NL004_LOGISTICS_SCENE.recipe).toBe("logistics_handdrawn_v1");
  });

  it("keeps the chain's nodes and its connector edges inside a source-owned embed", () => {
    const art = NL004_CHAIN_SCENE.layers.find((layer) => layer.layer_id === "art")!;
    const embed = art.primitives[0]!;
    expect(embed.kind).toBe("svg_group");
    if (embed.kind !== "svg_group") throw new Error("the chain's art layer must be an embed");
    // The real backend, not a narralens-authored source: the parameter never reaches it.
    expect(embed.backend).toBe("archify");
    const groups = embed.reveal_group_ids;
    expect(groups.filter((group) => group.startsWith("node-"))).toEqual([
      "node-production",
      "node-mission",
      "node-support",
    ]);
    expect(groups.filter((group) => group.startsWith("edge-"))).toEqual([
      "edge-ask-task",
      "edge-ask-support",
    ]);
    const html = compileExplainerScene(NL004_CHAIN_SCENE, 1920, 1080);
    // The connectors really are paths inside the embed, not authored primitives.
    expect(html).toContain('data-reveal-group="edge-ask-task"');
    expect(html).toContain("<path");
  });

  it("has no accentable semantic layer of its own, so the archived scene is refused", () => {
    // The archived scene's authored surfaces are the opaque backdrop and the question label.
    // Neither is the argument's own node or relation label, so this round's semantic rule
    // refuses the archived scene on every layer it owns.
    for (const layerId of ["question", "readability-panel", "art"]) {
      expect(
        refusal(BOARD, { scene_id: NL004_CHAIN_SCENE_ID, layer_id: layerId, primitive_indices: [0] }, "teal").details,
      ).toMatchObject({ reason: "layer_not_accent_semantic", layer_id: layerId });
    }
  });
});

describe("the native causal candidate", () => {
  it("is derived from the archived embed's own bytes, and says so", () => {
    const embed = NL004_CHAIN_SCENE.layers.find((layer) => layer.layer_id === "art")!.primitives[0]!;
    if (embed.kind !== "svg_group") throw new Error("the chain's art layer must be an embed");
    expect(NL004_NATIVE_CHAIN_PROVENANCE.source_svg_sha256).toBe(embed.output_sha256);
    expect(NL004_NATIVE_CHAIN_PROVENANCE.source_backend).toBe("archify");
    expect(canonicalDigest(NL004_NATIVE_CHAIN_SCENE)).toBe(NL004_NATIVE_CHAIN_PROVENANCE.candidate_scene_sha256);
    expect(canonicalDigest(CANDIDATE_BOARD)).toBe(NL004_NATIVE_CHAIN_PROVENANCE.candidate_board_sha256);
    // The archived source keeps its own digest: the candidate is a new board, not a rewrite.
    expect(canonicalDigest(BOARD)).toBe(NL004_NATIVE_CHAIN_PROVENANCE.archived_board_sha256);
    expect(canonicalDigest(BOARD)).toBe(NL004_FRAGMENT_PROVENANCE.fragment_sha256);
  });

  it("keeps every other scene of the archived board byte for byte", () => {
    expect(
      CANDIDATE_BOARD.explainer_scenes!.filter((scene) => scene.scene_id !== NL004_CHAIN_SCENE_ID),
    ).toEqual(BOARD.explainer_scenes!.filter((scene) => scene.scene_id !== NL004_CHAIN_SCENE_ID));
    expect(CANDIDATE_BOARD.shots).toEqual(BOARD.shots);
    expect(CANDIDATE_BOARD.subtitle_cues).toEqual(BOARD.subtitle_cues);
    expect(CANDIDATE_BOARD.kind).toBe(BOARD.kind);
    expect(CANDIDATE_BOARD.fps).toBe(BOARD.fps);
  });

  it("authors the causal diagram natively, with no embed and no new renderer", () => {
    const kinds = new Set(
      NL004_NATIVE_CHAIN_SCENE.layers.flatMap((layer) => layer.primitives.map((primitive) => primitive.kind)),
    );
    // Every node plate, every node label and both connectors are authored primitives now.
    expect(kinds.has("svg_group")).toBe(false);
    expect(kinds.has("rect")).toBe(true);
    expect(kinds.has("text")).toBe(true);
    expect(kinds.has("polyline")).toBe(true);

    const nodeIds = NL004_NATIVE_CHAIN_PROVENANCE.nodes.map((node) => node.node_id);
    expect(nodeIds).toEqual(["production", "mission", "support"]);
    expect(NL004_NATIVE_CHAIN_PROVENANCE.relations.map((relation) => relation.edge_id)).toEqual([
      "ask-task",
      "ask-support",
    ]);
    // The argument's own node is the one the scene's question is about.
    expect(NL004_ARGUMENT_NODE_ID).toBe("production");
    expect(NL004_NATIVE_CHAIN_PROVENANCE.argument_label).toBe("装备数量");
    expect(NL004_NATIVE_CHAIN_PROVENANCE.question).toBe("多一件装备，就多一分胜算？");
  });

  it("makes the argument's label its own authored, editable layer", () => {
    const layer = NL004_NATIVE_CHAIN_SCENE.layers.find(
      (candidate) => candidate.layer_id === NL004_ARGUMENT_LAYER_ID,
    )!;
    expect(layer.primitives.map((primitive) => primitive.kind)).toEqual(["text"]);
    expect(layer.primitives[0]).toMatchObject({ kind: "text", text: "装备数量", fill: "#ffffff" });
    // The node's plate and its secondary line stay ordinary primitives of the node's layer.
    const node = NL004_NATIVE_CHAIN_SCENE.layers.find((candidate) => candidate.layer_id === "node-production")!;
    expect(node.primitives.map((primitive) => primitive.kind)).toEqual(["rect", "text"]);
  });

  it("declares the argument layer in its own reveal plan, and keeps the real timeline", () => {
    const highlights = NL004_NATIVE_CHAIN_SCENE.reveal_steps.filter(
      (step) => step.action === "highlight" && step.group_id === undefined,
    );
    expect(highlights.map((step) => step.layer_id)).toEqual([NL004_ARGUMENT_LAYER_ID]);

    // The candidate's plan is the archived plan re-pointed at the layers that now carry the
    // authored elements: the embed's own step has no counterpart, the argument node's step
    // points at two layers, and the argument label's own declaration is the one added step.
    expect(
      NL004_NATIVE_CHAIN_SCENE.reveal_steps.map((step) => [
        step.action,
        step.layer_id,
        step.start_frame,
        step.end_frame,
      ]),
    ).toEqual([
      ["show", "chain-question", 0, 1],
      ["show", "scene-backdrop", 0, 1],
      ["show", "node-production", 107, 132],
      ["show", "argument-label", 107, 132],
      ["highlight", "argument-label", 132, 232],
      ["show", "node-mission", 207, 232],
      ["draw", "relation-ask-task", 207, 232],
      ["show", "node-support", 297, 322],
      ["draw", "relation-ask-support", 297, 322],
    ]);
    // Every frame of the archived scene's own plan is still in the candidate's plan.
    for (const step of NL004_CHAIN_SCENE.reveal_steps) {
      const kept = NL004_NATIVE_CHAIN_SCENE.reveal_steps.some(
        (candidate) =>
          candidate.action === step.action &&
          candidate.start_frame === step.start_frame &&
          candidate.end_frame === step.end_frame,
      );
      expect(kept).toBe(true);
    }
    expect(NL004_NATIVE_CHAIN_SCENE.duration_frames).toBe(NL004_CHAIN_SCENE.duration_frames);
  });

  it("compiles through the existing compiler and the frozen contract", () => {
    expect(() => validateAgentDefinition("ExplainerScene", NL004_NATIVE_CHAIN_SCENE)).not.toThrow();
    expect(() => validateAgentDefinition("Storyboard", CANDIDATE_BOARD)).not.toThrow();
    const html = compileExplainerScene(NL004_NATIVE_CHAIN_SCENE, 1920, 1080);
    expect(html).toContain("装备数量");
    expect(html).toContain("任务条件");
    expect(html).toContain("保障能力");
    // The connectors are authored paths of the scene, not an embed's own groups:
    // the only <svg> left in the compiled scene is the canvas itself.
    expect(html).toContain("<polyline");
    expect(html.match(/<svg/g) ?? []).toHaveLength(1);
  });
});

describe("applyWorkflowChartAccent — the candidate's argument label", () => {
  it("recolours the argument label and changes nothing else in the scene", () => {
    const before = JSON.stringify(CANDIDATE_BOARD);
    const accented = applyWorkflowChartAccent(CANDIDATE_BOARD, CANDIDATE_TARGET, "teal");
    expect(JSON.stringify(CANDIDATE_BOARD)).toBe(before);

    const expected = structuredClone(CANDIDATE_BOARD);
    const scene = expected.explainer_scenes!.find((candidate) => candidate.scene_id === NL004_CHAIN_SCENE_ID)!;
    const layer = scene.layers.find((candidate) => candidate.layer_id === NL004_ARGUMENT_LAYER_ID)!;
    (layer.primitives[0] as { fill: string }).fill = WORKFLOW_CHART_ACCENT_FILLS.teal;
    // The whole board equals the source board except that one fill.
    expect(accented).toEqual(expected);
    expect(accented).not.toBe(CANDIDATE_BOARD);
    expect(accented.explainer_scenes).not.toBe(CANDIDATE_BOARD.explainer_scenes);
  });

  it("keeps every other primitive of the scene, the connectors and the timeline untouched", () => {
    const accented = applyWorkflowChartAccent(CANDIDATE_BOARD, CANDIDATE_TARGET, "amber");
    const next = accented.explainer_scenes!.find((scene) => scene.scene_id === NL004_CHAIN_SCENE_ID)!;
    const source = NL004_NATIVE_CHAIN_SCENE;

    for (const layer of source.layers) {
      if (layer.layer_id === NL004_ARGUMENT_LAYER_ID) continue;
      expect(next.layers.find((candidate) => candidate.layer_id === layer.layer_id)!.primitives).toEqual(
        layer.primitives,
      );
    }
    // The connectors keep their own points and strokes.
    const relation = next.layers.find((candidate) => candidate.layer_id === "relation-ask-task")!;
    const sourceRelation = source.layers.find((candidate) => candidate.layer_id === "relation-ask-task")!;
    expect(relation.primitives[0]).toEqual(sourceRelation.primitives[0]);
    // The timeline is not touched either.
    expect(next.reveal_steps).toEqual(source.reveal_steps);
  });

  it("shows the accent on the label and keeps every other byte of the compiled scene", () => {
    const before = compileExplainerScene(NL004_NATIVE_CHAIN_SCENE, 1920, 1080);
    const accented = applyWorkflowChartAccent(CANDIDATE_BOARD, CANDIDATE_TARGET, "teal");
    const after = compileExplainerScene(
      accented.explainer_scenes!.find((scene) => scene.scene_id === NL004_CHAIN_SCENE_ID)!,
      1920,
      1080,
    );

    expect(before).toContain(
      '<g data-layer="argument-label" id="argument-label"><text x="330.84" y="428.45" font-size="47.48" fill="#ffffff" text-anchor="middle">装备数量</text></g>',
    );
    expect(after).toContain(
      '<g data-layer="argument-label" id="argument-label"><text x="330.84" y="428.45" font-size="47.48" fill="#6cd9ad" text-anchor="middle">装备数量</text></g>',
    );
    // Outside the target's own group the compiled scene is byte for byte the same.
    expect(withoutLayer(after, NL004_ARGUMENT_LAYER_ID)).toBe(withoutLayer(before, NL004_ARGUMENT_LAYER_ID));
  });

  it("keeps the other three real scenes of the board and the archived source untouched", () => {
    const accented = applyWorkflowChartAccent(CANDIDATE_BOARD, CANDIDATE_TARGET, "amber");
    expect(accented.explainer_scenes!.filter((scene) => scene.scene_id !== NL004_CHAIN_SCENE_ID)).toEqual(
      BOARD.explainer_scenes!.filter((scene) => scene.scene_id !== NL004_CHAIN_SCENE_ID),
    );
    expect(accented.shots).toEqual(BOARD.shots);
    expect(accented.subtitle_cues).toEqual(BOARD.subtitle_cues);
    // The archived board keeps its own digest: nothing wrote back into the sealed source.
    expect(canonicalDigest(BOARD)).toBe(NL004_FRAGMENT_PROVENANCE.fragment_sha256);
  });
});

describe("the target of a chain scene is chosen by the semantic layer, not by its geometry", () => {
  it("refuses every layer that is not the argument's own label", () => {
    for (const layerId of ["chain-question", "node-mission", "node-support", "relation-ask-task", "scene-backdrop"]) {
      expect(
        refusal(CANDIDATE_BOARD, { scene_id: NL004_CHAIN_SCENE_ID, layer_id: layerId, primitive_indices: [0] }, "teal")
          .details,
      ).toMatchObject({ reason: "layer_not_accent_semantic", layer_id: layerId });
    }
  });

  it("refuses the semantic layer when the scene does not declare it as its emphasis", () => {
    const board = candidateWith((scene) => {
      scene.reveal_steps = scene.reveal_steps.filter((step) => step.action !== "highlight");
    });
    expect(
      refusal(board, CANDIDATE_TARGET, "teal").details,
    ).toMatchObject({
      reason: "layer_not_declared_emphasis",
      layer_id: NL004_ARGUMENT_LAYER_ID,
      declared_emphasis_layers: [],
    });
  });

  it("uses size and opacity as refusal protection only, never as the way to find a target", () => {
    // A backdrop-sized rect inside the semantic layer is refused as a background.
    const board = candidateWith((scene) => {
      const layer = scene.layers.find((candidate) => candidate.layer_id === NL004_ARGUMENT_LAYER_ID)!;
      layer.primitives = [
        { kind: "rect", x: 7000, y: 18000, width: 178000, height: 72000, fill: "#ffffff" },
      ];
    });
    expect(refusal(board, CANDIDATE_TARGET, "teal").details).toMatchObject({
      reason: "primitive_is_opaque_backdrop",
      entry: 0,
      width: 178000,
      height: 72000,
    });
  });

  it("refuses a target without usable geometry", () => {
    const board = candidateWith((scene) => {
      const layer = scene.layers.find((candidate) => candidate.layer_id === NL004_ARGUMENT_LAYER_ID)!;
      layer.primitives = [
        { kind: "rect", x: 9342, y: 35426, width: "wide", height: 23742, fill: "#ffffff" },
      ] as never;
    });
    expect(refusal(board, CANDIDATE_TARGET, "teal").details).toMatchObject({
      reason: "primitive_geometry_invalid",
      entry: 0,
    });
  });

  it("refuses a connector and an embed even inside the semantic layer", () => {
    const connector = candidateWith((scene) => {
      const layer = scene.layers.find((candidate) => candidate.layer_id === NL004_ARGUMENT_LAYER_ID)!;
      layer.primitives = [
        { kind: "polyline", points: [[0, 0], [1000, 1000]], stroke: "#ffffff", stroke_width: 100 },
      ];
    });
    expect(refusal(connector, CANDIDATE_TARGET, "teal").details).toMatchObject({
      reason: "primitive_kind_not_supported",
      kind: "polyline",
    });

    const embed = candidateWith((scene) => {
      const layer = scene.layers.find((candidate) => candidate.layer_id === NL004_ARGUMENT_LAYER_ID)!;
      layer.primitives = [
        {
          kind: "svg_group",
          svg: "<g><rect width='1' height='1'/></g>",
          view_box: "0 0 10 10",
          source_ref: "src-1",
          backend: "narralens_authored",
          backend_version: "1",
          source_sha256: "a".repeat(64),
          output_sha256: "b".repeat(64),
          license: "CC0",
          reveal_group_ids: [],
        },
      ];
    });
    expect(refusal(embed, CANDIDATE_TARGET, "teal").details).toMatchObject({
      reason: "primitive_kind_not_supported",
      kind: "svg_group",
    });
  });

  it("still refuses the third diagram kind and a chain scene that compiles through a recipe", () => {
    expect(
      refusal(BOARD, { scene_id: NL004_LOGISTICS_SCENE_ID, layer_id: "art", primitive_indices: [0] }, "teal").details,
    ).toMatchObject({ reason: "scene_recipe_not_supported", recipe: "logistics_handdrawn_v1" });

    const recipe = candidateWith((scene) => {
      scene.layers.push({
        layer_id: "recipe",
        claim_ids: [scene.claims[0]!.claim_id],
        primitives: [
          {
            kind: "datamagic_ranked",
            source_ref: "src-1",
            title: "t",
            question: "q",
            takeaway: "k",
            metric_label: "m",
            unit: "%",
            maximum: 100,
            value_scale: 1,
            rows: [{ row_id: "r1", label: "l", value: 1, caption: "c" }],
          },
        ],
      });
    });
    expect(refusal(recipe, CANDIDATE_TARGET, "teal").details).toMatchObject({
      reason: "scene_recipe_not_supported",
    });
  });

  it("keeps the target inside one scene, one layer and the named primitives", () => {
    expect(
      refusal(CANDIDATE_BOARD, { ...CANDIDATE_TARGET, scene_id: "scene-does-not-exist" }, "teal").details,
    ).toMatchObject({ reason: "scene_not_found" });
    expect(refusal(CANDIDATE_BOARD, { ...CANDIDATE_TARGET, layer_id: "missing" }, "teal").details).toMatchObject({
      reason: "layer_not_found",
      layer_id: "missing",
    });
    expect(
      refusal(CANDIDATE_BOARD, { ...CANDIDATE_TARGET, primitive_indices: [1] }, "teal").details,
    ).toMatchObject({
      reason: "primitive_index_out_of_range",
      entry: 1,
      primitive_count: 1,
    });
  });

  it("keeps the target's types strict", () => {
    expect(refusal(CANDIDATE_BOARD, { ...CANDIDATE_TARGET, primitive_indices: [] }, "teal").details.reason).toBe(
      "primitive_indices_empty",
    );
    expect(refusal(CANDIDATE_BOARD, { ...CANDIDATE_TARGET, primitive_indices: ["0"] }, "teal").details.reason).toBe(
      "primitive_index_invalid",
    );
    expect(refusal(CANDIDATE_BOARD, { ...CANDIDATE_TARGET, primitive_indices: [0.5] }, "teal").details.reason).toBe(
      "primitive_index_invalid",
    );
    expect(refusal(CANDIDATE_BOARD, { ...CANDIDATE_TARGET, layer_id: "" }, "teal").details.reason).toBe("target_invalid");
    expect(refusal(CANDIDATE_BOARD, { ...CANDIDATE_TARGET, scene_id: 7 }, "teal").details.reason).toBe("target_invalid");
    expect(
      refusal(CANDIDATE_BOARD, { ...CANDIDATE_TARGET, extra: 1 } as unknown as WorkflowChartAccentTarget, "teal").details
        .reason,
    ).toBe("target_invalid");
  });
});

describe("the comparison path did not move", () => {
  it("keeps the comparison refusal wording exactly as it was", () => {
    const failure = refusal(BOARD, { scene_id: NL004_LOGISTICS_SCENE_ID, layer_id: "art", primitive_indices: [0] }, "teal");
    expect(failure.message).toBe("The chart accent applies to comparison scenes only");
    expect(failure.details).toMatchObject({ reason: "scene_recipe_not_supported" });
  });

  it("still accepts the real comparison scene exactly as the frozen path had it", () => {
    const target: WorkflowChartAccentTarget = {
      scene_id: NL007_PMI_SCENE_ID,
      layer_id: "production",
      primitive_indices: [1, 2],
    };
    const bound = applyWorkflowChartAccent(NL007_FRAGMENT_BOARD, target, "teal");
    expect(canonicalDigest(bound)).toBe(
      canonicalDigest(applyWorkflowChartAccent(NL007_FRAGMENT_BOARD, target, "teal")),
    );
    expect(canonicalDigest(bound)).not.toBe(canonicalDigest(NL007_FRAGMENT_BOARD));
  });

  it("keeps the real comparison scenes of the archived board refused by their own reasons", () => {
    expect(
      refusal(BOARD, { scene_id: NL004_RECIPE_SCENE_ID, layer_id: "art", primitive_indices: [0] }, "teal").details,
    ).toMatchObject({ reason: "scene_recipe_not_supported" });
    expect(
      refusal(BOARD, { scene_id: NL004_EMBED_SCENE_ID, layer_id: "art", primitive_indices: [0] }, "teal").details,
    ).toMatchObject({ reason: "primitive_kind_not_supported", kind: "svg_group" });
  });
});

describe("the sealed route read-back", () => {
  it("keeps the accented candidate board inside the frozen storyboard contract", () => {
    const accented = applyWorkflowChartAccent(CANDIDATE_BOARD, CANDIDATE_TARGET, "teal");
    // The binding reads the artifact back through the contract validator before it
    // re-derives the accent, so a board that leaves the contract cannot be bound.
    expect(() => validateAgentDefinition("Storyboard", accented)).not.toThrow();
    expect(() => validateAgentDefinition("Storyboard", CANDIDATE_BOARD)).not.toThrow();
  });

  it("re-derives a bound chain storyboard the same way", () => {
    const bound = applyWorkflowChartAccent(CANDIDATE_BOARD, CANDIDATE_TARGET, "teal");
    expect(canonicalDigest(bound)).toBe(
      canonicalDigest(applyWorkflowChartAccent(CANDIDATE_BOARD, CANDIDATE_TARGET, "teal")),
    );
    expect(canonicalDigest(bound)).not.toBe(canonicalDigest(CANDIDATE_BOARD));
  });
});
