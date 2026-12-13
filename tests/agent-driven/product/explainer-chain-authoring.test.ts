/**
 * D-02, round 5 — the production authoring of a chain scene's argument label.
 *
 * The independent review of round 3 found that the authoring entry had no production caller:
 * the candidate was assembled by a fixture, and the only callers of the production entry were
 * tests, fixtures and evidence scripts. Round 5 answers that with the publication path: the
 * storyboard an author publishes carries the selection of the source node in the scene's own
 * reveal plan, and the Host completes the authoring when the storyboard is published.
 *
 * This file is the focused check of that completion. The capability under test is:
 *   - the author's selection is read from the scene's own plan: the group of one embed the
 *     plan highlights — a source node, named by the source's own group, never by a wording;
 *   - the label of that node is read out of the source by the existing source adapter, with the
 *     source's own text, geometry, size and colour;
 *   - it is authored into the explicit semantic role layer the chart accent may target, and
 *     the scene's own plan gains the label's appearance and its emphasis;
 *   - the source's own bytes, geometry and alpha are untouched, and the label is shown exactly
 *     once, because the scene compiler leaves the source's own copy of that one element out.
 *
 * The scene under test is the real NL-004 chain scene; every other scene, shot and cue of the
 * real board is the archived one.
 */
import { describe, expect, it } from "vitest";
import type { ExplainerScene, Storyboard } from "../../../src/contracts/agent-driven-types.js";
import {
  authorChainNodeLabels,
  chainNodeSelections,
  CHAIN_ARGUMENT_LABEL_ROLE,
} from "../../../src/host/render/explainer-chain-authoring.js";
import { checkExplainerScenes, compileExplainerScene } from "../../../src/host/render/explainer-scene-compiler.js";
import { NL004_CHAIN_SCENE, NL004_CHAIN_SCENE_ID, NL004_FRAGMENT_BOARD } from "../fixtures/nl004-causal-storyboard-fragment.js";

/** The layer of the real chain scene that carries the source-owned diagram. */
const ART_LAYER_ID = "art";
/** The source's own group of the node the argument is about. */
const ARGUMENT_GROUP_ID = "node-production";
/** The windows of the author's own emphasis of that node. */
const EMPHASIS = { start_frame: 132, end_frame: 232 };

/** The chain scene as the author writes it: the archived scene, with the node selected. */
function selectedScene(groupId = ARGUMENT_GROUP_ID): ExplainerScene {
  const steps = NL004_CHAIN_SCENE.reveal_steps.map((step) => ({ ...step }));
  const emphasis = { action: "highlight" as const, layer_id: ART_LAYER_ID, group_id: groupId, ...EMPHASIS };
  // The plan stays ordered by its own frames.
  const at = steps.findIndex((step) => step.start_frame >= EMPHASIS.start_frame);
  steps.splice(at < 0 ? steps.length : at, 0, emphasis);
  return { ...NL004_CHAIN_SCENE, reveal_steps: steps };
}

/** The chain scene with the author's own highlight of one group, in the plan's own order. */
function selectedSceneOf(
  groupId: string,
  window: { start_frame: number; end_frame: number },
): ExplainerScene {
  const steps = NL004_CHAIN_SCENE.reveal_steps.map((step) => ({ ...step }));
  const emphasis = { action: "highlight" as const, layer_id: ART_LAYER_ID, group_id: groupId, ...window };
  // The highlight goes where the plan's own frames put it, so the plan stays ordered by them.
  const at = steps.findIndex((step) => step.start_frame > window.start_frame);
  steps.splice(at < 0 ? steps.length : at, 0, emphasis);
  return { ...NL004_CHAIN_SCENE, reveal_steps: steps };
}

/** The board an author publishes: the real board with the selected chain scene. */
function publishedBoard(scene: ExplainerScene = selectedScene()): Storyboard {
  return {
    ...NL004_FRAGMENT_BOARD,
    explainer_scenes: NL004_FRAGMENT_BOARD.explainer_scenes!.map((entry) =>
      entry.scene_id === NL004_CHAIN_SCENE_ID ? scene : entry,
    ),
  };
}

/** The chain scene of a produced board. */
function producedScene(board: Storyboard): ExplainerScene {
  return board.explainer_scenes!.find((scene) => scene.scene_id === NL004_CHAIN_SCENE_ID)!;
}

/** The visible text elements of a compiled page, in document order. */
const visibleTexts = (html: string): string[] => html.match(/<text[^>]*>[^<]*<\/text>/g) ?? [];

describe("the author's own selection of a source node", () => {
  it("is the group of one embed the scene's plan highlights", () => {
    expect(chainNodeSelections(selectedScene())).toEqual([
      { scene_id: NL004_CHAIN_SCENE_ID, layer_id: ART_LAYER_ID, group_id: ARGUMENT_GROUP_ID },
    ]);
  });

  it("is nothing in a scene that selects no node and nothing in another diagram kind", () => {
    expect(chainNodeSelections(NL004_CHAIN_SCENE)).toEqual([]);
    const comparison = NL004_FRAGMENT_BOARD.explainer_scenes!.find(
      (scene) => scene.recipe === "comparison_v1",
    )!;
    expect(chainNodeSelections(comparison)).toEqual([]);
  });
});

describe("the completion of the selection", () => {
  const board = publishedBoard();
  const result = authorChainNodeLabels(board);

  it("authors the source's own label into the explicit semantic role", () => {
    expect(result.authored).toHaveLength(1);
    expect(result.authored[0]).toMatchObject({
      scene_id: NL004_CHAIN_SCENE_ID,
      source_ref: "source",
      group_id: ARGUMENT_GROUP_ID,
      text: "装备数量",
    });
    const layer = producedScene(result.board).layers.find((entry) => entry.layer_id === CHAIN_ARGUMENT_LABEL_ROLE)!;
    expect(layer.claim_ids).toEqual(["claim"]);
    expect(layer.primitives).toEqual([
      {
        kind: "text",
        x: 33084,
        y: 42845,
        font_size: 4748,
        text: "装备数量",
        fill: "#ffffff",
        anchor: "middle",
      },
    ]);
  });

  it("takes the label's windows from the scene's own reveal plan", () => {
    const steps = producedScene(result.board).reveal_steps;
    const labelShow = steps.find((step) => step.layer_id === CHAIN_ARGUMENT_LABEL_ROLE && step.action === "show")!;
    const labelHighlight = steps.find(
      (step) => step.layer_id === CHAIN_ARGUMENT_LABEL_ROLE && step.action === "highlight",
    )!;
    expect(labelShow).toMatchObject({ start_frame: 107, end_frame: 132 });
    expect(labelHighlight).toMatchObject({ start_frame: 132, end_frame: 232 });
    // The author's own emphasis of the selected node stays the last highlight of the plan, so
    // the compiled page focuses that node and dims its peers, not the whole diagram.
    const highlights = steps.filter((step) => step.action === "highlight");
    expect(highlights.at(-1)).toMatchObject({ layer_id: ART_LAYER_ID, group_id: ARGUMENT_GROUP_ID });
    // The plan stays ordered by its own frames.
    const frames = steps.map((step) => step.start_frame);
    expect(frames).toEqual([...frames].sort((left, right) => left - right));
  });

  it("keeps the base diagram's own bytes and every one of its alphas", () => {
    const before = NL004_CHAIN_SCENE.layers.find((layer) => layer.layer_id === ART_LAYER_ID)!.primitives[0];
    const after = producedScene(result.board).layers.find((layer) => layer.layer_id === ART_LAYER_ID)!.primitives[0];
    expect(after).toEqual(before);
    const page = compileExplainerScene(producedScene(result.board), 1920, 1080);
    expect(page).toContain("rgba(6,78,59,0.4)");
  });

  it("shows the label exactly once and leaves the other labels of the base alone", () => {
    const page = compileExplainerScene(producedScene(result.board), 1920, 1080);
    expect(visibleTexts(page).filter((text) => text.includes("装备数量"))).toHaveLength(1);
    for (const text of ["任务条件", "保障能力", "先看造出多少", "还要问", "接着问"]) {
      expect(visibleTexts(page).filter((entry) => entry.includes(text))).toHaveLength(1);
    }
    // The source's own copy of that one element is the one thing that is not drawn again.
    expect(visibleTexts(page).some((text) => text.includes("data-node-label") && text.includes("装备数量"))).toBe(false);
  });

  it("produces a board the production scene validation accepts", () => {
    expect(() => checkExplainerScenes(result.board)).not.toThrow();
  });

  it("leaves every other scene, shot and cue of the real board unchanged", () => {
    expect(result.board.shots).toEqual(NL004_FRAGMENT_BOARD.shots);
    expect(result.board.subtitle_cues).toEqual(NL004_FRAGMENT_BOARD.subtitle_cues);
    expect(result.board.explainer_scenes!.filter((scene) => scene.scene_id !== NL004_CHAIN_SCENE_ID)).toEqual(
      NL004_FRAGMENT_BOARD.explainer_scenes!.filter((scene) => scene.scene_id !== NL004_CHAIN_SCENE_ID),
    );
  });
});

describe("what the completion does not do", () => {
  it("leaves a board that selects nothing exactly as it came", () => {
    const board = publishedBoard(NL004_CHAIN_SCENE);
    const result = authorChainNodeLabels(board);
    expect(result.authored).toEqual([]);
    expect(result.skipped).toEqual([{ scene_id: NL004_CHAIN_SCENE_ID, reason: "no_node_selected" }]);
    expect(result.board).toBe(board);
  });

  it("leaves a scene that selects more than one node alone", () => {
    const scene = selectedScene();
    const steps = scene.reveal_steps.map((step) => ({ ...step }));
    // The second node is pointed at inside the window of the plan that shows it, so the plan
    // itself stays legal; what is wrong is only that there are two nodes now.
    steps.splice(steps.findIndex((step) => step.start_frame > 210), 0, {
      action: "highlight",
      layer_id: ART_LAYER_ID,
      group_id: "node-mission",
      start_frame: 210,
      end_frame: 232,
    });
    const result = authorChainNodeLabels(publishedBoard({ ...scene, reveal_steps: steps }));
    expect(result.authored).toEqual([]);
    expect(result.skipped).toEqual([{ scene_id: NL004_CHAIN_SCENE_ID, reason: "several_nodes_selected" }]);
  });

  it("leaves a node that declares no label alone", () => {
    const result = authorChainNodeLabels(
      publishedBoard(selectedSceneOf("edge-ask-task", { start_frame: 210, end_frame: 232 })),
    );
    expect(result.authored).toEqual([]);
    expect(result.skipped).toEqual([
      { scene_id: NL004_CHAIN_SCENE_ID, reason: "CHAIN_LABEL_NOT_LOCATABLE" },
    ]);
  });

  it("leaves a plan that points at a node no embed carries alone", () => {
    // The plan names a group that no source carries: the plan is not legal in the semantic
    // reading, so the board is published as its author wrote it.
    const scene = selectedSceneOf("group-of-nothing", { start_frame: 210, end_frame: 232 });
    const result = authorChainNodeLabels(publishedBoard(scene));
    expect(result.authored).toEqual([]);
    expect(result.skipped).toEqual([
      { scene_id: NL004_CHAIN_SCENE_ID, reason: "CHAIN_LABEL_INPUT_NOT_SEMANTICALLY_VALID" },
    ]);
  });

  it("does not author the same label twice", () => {
    const first = authorChainNodeLabels(publishedBoard());
    const second = authorChainNodeLabels(first.board);
    expect(second.authored).toEqual([]);
    expect(second.skipped).toEqual([
      { scene_id: NL004_CHAIN_SCENE_ID, reason: "CHAIN_LABEL_LAYER_ALREADY_AUTHORED" },
    ]);
    expect(second.board).toBe(first.board);
  });
});
