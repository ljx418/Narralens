import { describe, expect, it } from "vitest";
import type { ExplainerScene, Storyboard } from "../../../src/contracts/agent-driven-types.js";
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
  NL007_CONTROL_SCENE_ID,
  NL007_FRAGMENT_BOARD,
  NL007_FRAGMENT_PROVENANCE,
  NL007_PMI_SCENE_ID,
} from "../fixtures/nl007-pmi-storyboard-fragment.js";

/** The checked-in NL-007 fragment. A generated product would not carry its source digests. */
const BOARD: Storyboard = NL007_FRAGMENT_BOARD;

const PMI_SCENE_ID = NL007_PMI_SCENE_ID;
const PMI = BOARD.explainer_scenes!.find((scene) => scene.scene_id === PMI_SCENE_ID)!;
const TARGET: WorkflowChartAccentTarget = {
  scene_id: PMI_SCENE_ID,
  layer_id: "production",
  primitive_indices: [1, 2],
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

/** Only the production layer's own group is excised, so every other byte is compared. */
function withoutLayer(html: string, layerId: string): string {
  return html.replace(new RegExp(`<g data-layer="${layerId}"[\\s\\S]*?</g>`), `<g data-layer="${layerId}"/>`);
}

/** A minimal business-shaped board used only for refusals; never compiled, never a source. */
function minimalBoard(): Storyboard {
  return {
    kind: "storyboard",
    fps: 30,
    shots: [
      { shot_id: "shot-1", paragraph_id: "p-1", asset_id: null, duration_frames: 60, caption: "cap", concept_text: "" },
    ],
    explainer_scenes: [
      {
        scene_id: "scene-1",
        shot_id: "shot-1",
        paragraph_id: "p-1",
        duration_frames: 60,
        fps: 30,
        design_width: 1920,
        design_height: 1080,
        recipe: "comparison_v1",
        coordinate_unit: "centipixel",
        sources: [{ source_id: "src-1", sha256: "a".repeat(64), kind: "verified_data", label: "来源" }],
        claims: [{ claim_id: "claim-1", kind: "fact", source_ids: ["src-1"] }],
        layers: [
          {
            layer_id: "bars",
            claim_ids: ["claim-1"],
            primitives: [
              { kind: "rect", x: 1000, y: 1000, width: 20000, height: 4000, fill: "#112233" },
              { kind: "text", x: 1000, y: 9000, font_size: 2800, text: "50.5", fill: "#112233", anchor: "start" },
              { kind: "polyline", points: [[0, 0], [1000, 1000]], stroke: "#112233", stroke_width: 100 },
            ],
          },
          {
            layer_id: "art",
            claim_ids: ["claim-1"],
            primitives: [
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
            ],
          },
        ],
        reveal_steps: [
          { layer_id: "bars", start_frame: 0, end_frame: 10, action: "show" },
          { layer_id: "art", start_frame: 0, end_frame: 10, action: "show" },
        ],
      },
    ],
  };
}

const MINIMAL_TARGET: WorkflowChartAccentTarget = {
  scene_id: "scene-1",
  layer_id: "bars",
  primitive_indices: [0],
};

describe("the pinned NL-007 fragment", () => {
  it("is the recorded source fragment, not a generated product", () => {
    expect(NL007_FRAGMENT_PROVENANCE.source_ref.version).toBe(1);
    // The real artifact digest travels with the fixture; the fragment itself is a subset,
    // so it carries its own digest rather than the source one.
    expect(NL007_FRAGMENT_PROVENANCE.source_storyboard_sha256).toBe(NL007_FRAGMENT_PROVENANCE.source_ref.sha256);
    expect(NL007_FRAGMENT_PROVENANCE.source_storyboard_sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(canonicalDigest(BOARD)).toBe(NL007_FRAGMENT_PROVENANCE.fragment_sha256);
  });

  it("carries the real chart scene and one real control scene with their source digests", () => {
    expect(BOARD.explainer_scenes).toHaveLength(2);
    expect(canonicalDigest(PMI)).toBe(NL007_FRAGMENT_PROVENANCE.scene_sha256[PMI_SCENE_ID]);
    const control = BOARD.explainer_scenes!.find((scene) => scene.scene_id === NL007_CONTROL_SCENE_ID)!;
    expect(canonicalDigest(control)).toBe(NL007_FRAGMENT_PROVENANCE.scene_sha256[NL007_CONTROL_SCENE_ID]);
    // The fragment is a subset: the source board digest is not the fragment digest.
    expect(NL007_FRAGMENT_PROVENANCE.fragment_sha256).not.toBe(NL007_FRAGMENT_PROVENANCE.source_storyboard_sha256);
  });

  it("carries the PMI production layer this ticket consumes", () => {
    const layer = PMI.layers.find((candidate) => candidate.layer_id === "production")!;
    expect(layer.primitives.map((primitive) => primitive.kind)).toEqual(["text", "rect", "text"]);
    expect(layer.primitives[0]).toMatchObject({ kind: "text", text: "生产指数", fill: "#f2eee7" });
    expect(layer.primitives[1]).toMatchObject({ kind: "rect", fill: "#f4c778" });
    expect(layer.primitives[2]).toMatchObject({ kind: "text", text: "50.5", fill: "#f4c778" });
    expect(PMI.recipe).toBe("comparison_v1");
  });
});

describe("applyWorkflowChartAccent — real PMI production layer", () => {
  it("rewrites only the targeted fills and keeps every other field", () => {
    const before = JSON.stringify(BOARD);
    const accented = applyWorkflowChartAccent(BOARD, TARGET, "teal");
    expect(JSON.stringify(BOARD)).toBe(before);

    const expected = structuredClone(BOARD);
    const expectedLayer = expected.explainer_scenes!.find((scene) => scene.scene_id === PMI_SCENE_ID)!.layers.find(
      (layer) => layer.layer_id === "production",
    )!;
    (expectedLayer.primitives[1] as { fill: string }).fill = WORKFLOW_CHART_ACCENT_FILLS.teal;
    (expectedLayer.primitives[2] as { fill: string }).fill = WORKFLOW_CHART_ACCENT_FILLS.teal;
    expect(accented).toEqual(expected);
    expect(accented).not.toBe(BOARD);
    expect(accented.explainer_scenes).not.toBe(BOARD.explainer_scenes);
  });

  it("shows the controlled fill and the real data text in the compiled HTML", () => {
    const before = compileExplainerScene(PMI, 1920, 1080);
    const accented = applyWorkflowChartAccent(BOARD, TARGET, "teal");
    const after = compileExplainerScene(accented.explainer_scenes!.find((s) => s.scene_id === PMI_SCENE_ID)!, 1920, 1080);

    expect(before).toContain('<rect x="985" y="426" width="340" height="74" fill="#f4c778"/>');
    expect(before).toContain('<text x="1355" y="485" font-size="56" fill="#f4c778" text-anchor="start">50.5</text>');
    expect(after).toContain('<rect x="985" y="426" width="340" height="74" fill="#6cd9ad"/>');
    expect(after).toContain('<text x="1355" y="485" font-size="56" fill="#6cd9ad" text-anchor="start">50.5</text>');
    // The real data text and label survive the colour change.
    expect(after).toContain('<text x="115" y="489" font-size="40" fill="#f2eee7" text-anchor="start">生产指数</text>');
    expect(after).toContain(">50.5<");
    expect(after).toContain(">新订单指数<");
    expect(after).toContain(">49.4<");
  });

  it("leaves every other byte of the compiled page untouched", () => {
    const before = compileExplainerScene(PMI, 1920, 1080);
    const accented = applyWorkflowChartAccent(BOARD, TARGET, "teal");
    const after = compileExplainerScene(accented.explainer_scenes!.find((s) => s.scene_id === PMI_SCENE_ID)!, 1920, 1080);

    expect(after).not.toBe(before);
    expect(withoutLayer(after, "production")).toBe(withoutLayer(before, "production"));
    // The frame accent bar and the orders bar keep their own authored colours.
    expect(after).toContain('<rect x="105" y="96" width="106" height="4" fill="#f4c778"/>');
    expect(after).toContain('<rect x="577" y="590" width="408" height="74" fill="#80cccc"/>');
  });

  it("applies the amber accent to a second real layer", () => {
    const accented = applyWorkflowChartAccent(
      BOARD,
      { scene_id: PMI_SCENE_ID, layer_id: "orders", primitive_indices: [1, 2] },
      "amber",
    );
    const after = compileExplainerScene(accented.explainer_scenes!.find((s) => s.scene_id === PMI_SCENE_ID)!, 1920, 1080);
    expect(after).toContain('<rect x="577" y="590" width="408" height="74" fill="#f4c778"/>');
    expect(after).toContain('<text x="547" y="648" font-size="56" fill="#f4c778" text-anchor="end">49.4</text>');
    expect(after).toContain('<rect x="985" y="426" width="340" height="74" fill="#f4c778"/>');
  });

  it("keeps the board's other scenes byte-identical", () => {
    const accented = applyWorkflowChartAccent(BOARD, TARGET, "teal");
    expect(accented.explainer_scenes!.filter((scene) => scene.scene_id !== PMI_SCENE_ID)).toEqual(
      BOARD.explainer_scenes!.filter((scene) => scene.scene_id !== PMI_SCENE_ID),
    );
    expect(accented.shots).toEqual(BOARD.shots);
    expect(accented.subtitle_cues).toEqual(BOARD.subtitle_cues);
  });
});

describe("applyWorkflowChartAccent — refusals", () => {
  it("refuses an accent outside the closed enum", () => {
    for (const accent of ["red", "AMBER", "", undefined, null, 3, "#6cd9ad", "toString"]) {
      expect(refusal(minimalBoard(), MINIMAL_TARGET, accent).details.reason).toBe("accent_not_supported");
    }
  });

  it("refuses a target that is not exactly the three approved fields", () => {
    const board = minimalBoard();
    for (const target of [null, [], "production", {}, { scene_id: "scene-1", layer_id: "bars" }]) {
      expect(refusal(board, target, "amber").details.reason).toBe("target_invalid");
    }
    expect(
      refusal(board, { ...MINIMAL_TARGET, script: "alert(1)" }, "amber").details,
    ).toMatchObject({ reason: "target_invalid", unexpected: ["script"] });
    expect(refusal(board, { ...MINIMAL_TARGET, scene_id: 7 }, "amber").details.reason).toBe("target_invalid");
    expect(refusal(board, { ...MINIMAL_TARGET, layer_id: "" }, "amber").details.reason).toBe("target_invalid");
    expect(refusal(board, { ...MINIMAL_TARGET, primitive_indices: "0" }, "amber").details.reason).toBe("target_invalid");
  });

  it("refuses an index list that is empty, unsafe, repeated or out of range", () => {
    const board = minimalBoard();
    expect(refusal(board, { ...MINIMAL_TARGET, primitive_indices: [] }, "amber").details.reason).toBe(
      "primitive_indices_empty",
    );
    for (const entry of [0.5, Number.NaN, Number.POSITIVE_INFINITY, "0", null, 2 ** 53]) {
      expect(refusal(board, { ...MINIMAL_TARGET, primitive_indices: [entry] }, "amber").details.reason).toBe(
        "primitive_index_invalid",
      );
    }
    expect(refusal(board, { ...MINIMAL_TARGET, primitive_indices: [1, 1] }, "amber").details).toMatchObject({
      reason: "primitive_index_duplicate",
      entry: 1,
    });
    for (const entry of [3, -1, 99]) {
      expect(refusal(board, { ...MINIMAL_TARGET, primitive_indices: [entry] }, "amber").details).toMatchObject({
        reason: "primitive_index_out_of_range",
        entry,
        primitive_count: 3,
      });
    }
  });

  it("refuses an unknown or ambiguous scene", () => {
    const board = minimalBoard();
    expect(refusal(board, { ...MINIMAL_TARGET, scene_id: "scene-9" }, "amber").details).toMatchObject({
      reason: "scene_not_found",
      scene_id: "scene-9",
    });
    const ambiguous = minimalBoard();
    ambiguous.explainer_scenes!.push(structuredClone(ambiguous.explainer_scenes![0]!) as ExplainerScene);
    expect(refusal(ambiguous, MINIMAL_TARGET, "amber").details).toMatchObject({
      reason: "scene_ambiguous",
      matches: [0, 1],
    });
  });

  it("refuses an unknown or ambiguous layer", () => {
    const board = minimalBoard();
    expect(refusal(board, { ...MINIMAL_TARGET, layer_id: "missing" }, "amber").details).toMatchObject({
      reason: "layer_not_found",
      layer_id: "missing",
    });
    const ambiguous = minimalBoard();
    ambiguous.explainer_scenes![0]!.layers.push(structuredClone(ambiguous.explainer_scenes![0]!.layers[0]!));
    expect(refusal(ambiguous, MINIMAL_TARGET, "amber").details).toMatchObject({
      reason: "layer_ambiguous",
      matches: [0, 2],
    });
  });

  it("refuses a chain scene without a semantic argument layer and refuses a third diagram kind", () => {
    // A conditional chain scene is accentable only on the layer it declares as the argument's
    // own node or relation label. This minimal board declares no such layer, so the chain kind
    // is refused by the semantic rule instead of being accepted.
    const chain = minimalBoard();
    chain.explainer_scenes![0]!.recipe = "conditional_chain_v1";
    expect(refusal(chain, MINIMAL_TARGET, "amber").details).toMatchObject({
      reason: "layer_not_accent_semantic",
      layer_id: "bars",
    });

    const logistics = minimalBoard();
    logistics.explainer_scenes![0]!.recipe = "logistics_handdrawn_v1";
    expect(refusal(logistics, MINIMAL_TARGET, "amber").details).toMatchObject({
      reason: "scene_recipe_not_supported",
      recipe: "logistics_handdrawn_v1",
    });
  });

  it("refuses a scene that compiles through a recipe primitive", () => {
    const board = minimalBoard();
    board.explainer_scenes![0]!.layers[1]!.primitives = [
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
    ];
    expect(refusal(board, MINIMAL_TARGET, "amber").details.reason).toBe("scene_recipe_not_supported");
  });

  it("refuses an SVG group, a recipe primitive and a line", () => {
    const board = minimalBoard();
    expect(refusal(board, { ...MINIMAL_TARGET, primitive_indices: [2] }, "amber").details).toMatchObject({
      reason: "primitive_kind_not_supported",
      kind: "polyline",
    });
    expect(
      refusal(board, { ...MINIMAL_TARGET, layer_id: "art", primitive_indices: [0] }, "amber").details,
    ).toMatchObject({ reason: "primitive_kind_not_supported", kind: "svg_group" });
  });

  it("refuses a board that carries no explainer scenes", () => {
    expect(refusal(null, MINIMAL_TARGET, "amber").details.reason).toBe("board_invalid");
    expect(refusal([], MINIMAL_TARGET, "amber").details.reason).toBe("board_invalid");
    expect(refusal({ kind: "storyboard", fps: 30, shots: [] }, MINIMAL_TARGET, "amber").details.reason).toBe(
      "board_scenes_missing",
    );
  });

  it("refuses non-plain data without ever invoking an accessor", () => {
    const board = minimalBoard();
    let invoked = false;
    Object.defineProperty(board.shots[0]!, "caption", {
      get: () => {
        invoked = true;
        return "cap";
      },
      enumerable: true,
    });
    expect(refusal(board, MINIMAL_TARGET, "amber").details).toMatchObject({ reason: "board_not_plain_data" });
    expect(invoked).toBe(false);

    const symbolBoard = minimalBoard();
    Object.defineProperty(symbolBoard, Symbol("extra"), { value: 1, enumerable: true });
    expect(refusal(symbolBoard, MINIMAL_TARGET, "amber").details.reason).toBe("board_not_plain_data");

    const dated = minimalBoard();
    (dated.shots[0] as unknown as Record<string, unknown>).caption = new Date();
    expect(refusal(dated, MINIMAL_TARGET, "amber").details.reason).toBe("board_not_plain_data");
  });

  it("leaves the input untouched on every refusal path", () => {
    const board = minimalBoard();
    const before = JSON.stringify(board);
    refusal(board, { ...MINIMAL_TARGET, primitive_indices: [2] }, "amber");
    refusal(board, { ...MINIMAL_TARGET, scene_id: "scene-9" }, "amber");
    refusal(board, MINIMAL_TARGET, "red");
    expect(JSON.stringify(board)).toBe(before);
  });
});
