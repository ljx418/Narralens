/**
 * D-02, round 3 and round 4 — the authored causal label of a conditional chain scene.
 *
 * MAIN's ruling for round 3: the causal label is provided explicitly, either by the author
 * or by the existing `ExplainerSourceAdapter`; the Archify base diagram keeps all of its
 * geometry and all of its alpha; the target is an explicit role only; the colour is changeable
 * on its own; and the label must not appear twice. The production entry has to generate the
 * candidate once — a fixture constructor is not production wiring — and the candidate then goes
 * through the current production compile and the local parameter read-back.
 *
 * Round 4 closes the two findings of the independent review of round 3:
 *   - the production authoring entry is `authorChartAccentLabel`: the author names the scene,
 *     the source and the node, and the entry returns the board to publish;
 *   - the omission of the source's own copy of the label is bound to one located node of one
 *     embed, not to a wording, so a wording two embeds share and an ordinary text of that
 *     wording keep their own copies.
 *
 * This file is the focused check of that claim. The production capability under test is:
 *   - `adaptExplainerSource` reads the labels the source itself declares (`data-node-label` on
 *     a group, the same marker on the text element that shows it) and maps them into the
 *     scene's own centipixel canvas;
 *   - `authorChartAccentLabel` authors the selected node of the selected source into an
 *     explicit semantic role layer and returns the board to publish;
 *   - the scene compiler leaves the source's own copy of that one element out of the
 *     rendering, so the label is shown exactly once;
 *   - `applyWorkflowChartAccent` recolours that role layer's fill and nothing else.
 *
 * The candidate is the real NL-004 chain scene with one authored label; every other scene,
 * shot and cue of the real board is the archived one.
 */
import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import type { ExplainerScene, ExplainerSvgGroup, Storyboard } from "../../../src/contracts/agent-driven-types.js";
import { validateAgentDefinition } from "../../../src/contracts/agent-driven-validator.js";
import { applyWorkflowChartAccent } from "../../../src/host/creative/workflow-route-storyboard.js";
import { checkExplainerScenes, compileExplainerScene } from "../../../src/host/render/explainer-scene-compiler.js";
import { adaptExplainerSource } from "../../../src/host/render/explainer-source-adapter.js";
import { authorCausalLabelLayer, authorChartAccentLabel } from "../../../src/host/render/explainer-causal-label.js";
import {
  NL004_CHAIN_SCENE,
  NL004_CHAIN_SCENE_ID,
  NL004_FRAGMENT_BOARD,
  NL004_FRAGMENT_PROVENANCE,
} from "../fixtures/nl004-causal-storyboard-fragment.js";
import {
  NL004_ARGUMENT_GROUP_ID,
  NL004_ARGUMENT_LAYER_ID,
  NL004_AUTHORED_LABEL_BOARD,
  NL004_AUTHORED_LABEL_PROVENANCE,
  NL004_AUTHORED_LABEL_SCENE,
} from "../fixtures/nl004-causal-chain-authored-label-scene.js";

const sha = (value: string): string => createHash("sha256").update(value, "utf8").digest("hex");
const ARCHIVED_EMBED = (() => {
  const embed = NL004_CHAIN_SCENE.layers
    .flatMap((layer) => layer.primitives)
    .find((primitive) => primitive.kind === "svg_group");
  if (embed?.kind !== "svg_group") throw new Error("the real chain scene must carry its diagram as an embed");
  return embed;
})();
const CANDIDATE_EMBED = (() => {
  const embed = NL004_AUTHORED_LABEL_SCENE.layers
    .flatMap((layer) => layer.primitives)
    .find((primitive) => primitive.kind === "svg_group");
  if (embed?.kind !== "svg_group") throw new Error("the candidate chain scene must keep its diagram as an embed");
  return embed;
})();
/** The visible text elements of a compiled page, in document order. */
const visibleTexts = (html: string): string[] => html.match(/<text[^>]*>[^<]*<\/text>/g) ?? [];
/** Every JSON path whose value differs between two boards. */
const differingPaths = (before: unknown, after: unknown, path = "$"): string[] => {
  if (JSON.stringify(before) === JSON.stringify(after)) return [];
  if (typeof before !== "object" || before === null || typeof after !== "object" || after === null) {
    return [path];
  }
  if (Array.isArray(before) && Array.isArray(after)) {
    const paths: string[] = [];
    for (let index = 0; index < Math.max(before.length, after.length); index += 1) {
      paths.push(...differingPaths(before[index], after[index], `${path}[${index}]`));
    }
    return paths;
  }
  const keys = new Set([...Object.keys(before), ...Object.keys(after)]);
  const paths: string[] = [];
  for (const key of [...keys].sort()) {
    paths.push(...differingPaths((before as Record<string, unknown>)[key], (after as Record<string, unknown>)[key], `${path}.${key}`));
  }
  return paths;
};

describe("the source's own causal labels", () => {
  it("reads the labels the Archify source itself declares, with their own geometry", () => {
    const adapted = adaptExplainerSource(ARCHIVED_EMBED, "label-probe");
    expect(adapted.labels.map((label) => label.group_id)).toEqual([
      "node-production",
      "node-mission",
      "node-support",
    ]);
    expect(adapted.labels.map((label) => label.text)).toEqual(["装备数量", "任务条件", "保障能力"]);
    // The geometry is the source's own text position, mapped by the nested viewport's placement.
    expect(adapted.labels[0]?.primitive).toEqual({
      kind: "text",
      x: 33084,
      y: 42845,
      font_size: 4748,
      text: "装备数量",
      fill: "#ffffff",
      anchor: "middle",
    });
    expect(adapted.labels[1]?.primitive.x).toBe(94457);
    expect(adapted.labels[2]?.primitive.x).toBe(155830);
  });

  it("offers no label for a source that does not declare one", () => {
    const raw = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1920 1080" width="1920" height="1080"><g id="one"><text x="10" y="20" font-size="16" fill="#ffffff">普通文字</text></g></svg>`;
    const embed: ExplainerSvgGroup = {
      kind: "svg_group",
      svg: raw,
      view_box: "0 0 1920 1080",
      source_ref: "source1",
      backend: "archify",
      backend_version: "2.17",
      source_sha256: "a".repeat(64),
      output_sha256: sha(raw),
      license: "MIT",
      reveal_group_ids: ["one"],
    };
    expect(adaptExplainerSource(embed, "plain-probe").labels).toEqual([]);
  });

  it("leaves out only the marked element of the group it is asked for", () => {
    const raw = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1920 1080" width="1920" height="1080"><g id="one"><text data-node-label="" x="10" y="20" font-size="16" fill="#ffffff">重复</text></g><g id="two"><text x="30" y="40" font-size="16" fill="#ffffff">重复</text></g></svg>`;
    const embed: ExplainerSvgGroup = {
      kind: "svg_group",
      svg: raw,
      view_box: "0 0 1920 1080",
      source_ref: "source1",
      backend: "archify",
      backend_version: "2.17",
      source_sha256: "a".repeat(64),
      output_sha256: sha(raw),
      license: "MIT",
      reveal_group_ids: ["one", "two"],
    };
    // The wording appears twice, but only one element is the source's own marked label: the
    // other one is an ordinary text and keeps its copy.
    const adapted = adaptExplainerSource(embed, "ambiguous-probe", { omitLabelGroups: ["one"] });
    expect(adapted.svg.match(/重复/g)).toHaveLength(1);
    // A group that declares no label cannot be left out: it is refused rather than guessed at.
    expect(() => adaptExplainerSource(embed, "ambiguous-probe", { omitLabelGroups: ["two"] })).toThrow(
      "INVALID_EXPLAINER_SVG_SOURCE",
    );
    // Without that request the same source is read as it always was.
    expect(adaptExplainerSource(embed, "ambiguous-probe").labels).toHaveLength(1);
  });
});

describe("the authored causal label", () => {
  it("authors the source's own label into the declared semantic role", () => {
    const authored = authorCausalLabelLayer(ARCHIVED_EMBED, {
      group_id: NL004_ARGUMENT_GROUP_ID,
      layer_id: NL004_ARGUMENT_LAYER_ID,
      claim_ids: ["claim"],
    });
    expect(authored.layer.layer_id).toBe(NL004_ARGUMENT_LAYER_ID);
    expect(authored.layer.claim_ids).toEqual(["claim"]);
    expect(authored.layer.primitives).toHaveLength(1);
    expect(authored.layer.primitives[0]).toEqual({
      kind: "text",
      x: 33084,
      y: 42845,
      font_size: 4748,
      text: "装备数量",
      fill: "#ffffff",
      anchor: "middle",
    });
  });

  it("refuses a role outside the semantic whitelist and a group that names no label", () => {
    expect(() =>
      authorCausalLabelLayer(ARCHIVED_EMBED, {
        group_id: NL004_ARGUMENT_GROUP_ID,
        layer_id: "question",
        claim_ids: ["claim"],
      }),
    ).toThrow("CAUSAL_LABEL_ROLE_NOT_DECLARED");
    expect(() =>
      authorCausalLabelLayer(ARCHIVED_EMBED, {
        group_id: "edge-ask-task",
        layer_id: NL004_ARGUMENT_LAYER_ID,
        claim_ids: ["claim"],
      }),
    ).toThrow("CAUSAL_LABEL_NOT_LOCATABLE");
  });

  it("writes the windows it is given and refuses windows of another layer", () => {
    const request = {
      scene_id: NL004_CHAIN_SCENE_ID,
      source_ref: "source",
      group_id: NL004_ARGUMENT_GROUP_ID,
      layer_id: NL004_ARGUMENT_LAYER_ID,
      selected_layer_id: "art",
      windows: {
        show: { start_frame: 107, end_frame: 132 },
        emphasis: { start_frame: 132, end_frame: 232 },
      },
    };
    // The entrance of the label is the show step of the SELECTED layer, and the emphasis is
    // the window the caller was given. A group id says which node, never when.
    const authored = authorChartAccentLabel(NL004_FRAGMENT_BOARD, request);
    expect(authored.windows).toEqual(request.windows);
    const steps = authored.scene.reveal_steps ?? [];
    expect(steps.find((step) => step.layer_id === NL004_ARGUMENT_LAYER_ID && step.action === "show")).toMatchObject({
      start_frame: 107,
      end_frame: 132,
    });
    expect(
      steps.find((step) => step.layer_id === NL004_ARGUMENT_LAYER_ID && step.action === "highlight"),
    ).toMatchObject({ start_frame: 132, end_frame: 232 });
    // A layer that does not carry the group is not the entrance of this node.
    expect(() =>
      authorChartAccentLabel(NL004_FRAGMENT_BOARD, { ...request, selected_layer_id: "question" }),
    ).toThrow("CHAIN_LABEL_GROUP_NOT_IN_SELECTED_LAYER");
    // A window that is not the selected layer's entrance is refused rather than approximated.
    expect(() =>
      authorChartAccentLabel(NL004_FRAGMENT_BOARD, {
        ...request,
        windows: { ...request.windows, show: { start_frame: 0, end_frame: 1 } },
      }),
    ).toThrow("CHAIN_LABEL_SHOW_WINDOW_NOT_IN_SELECTED_LAYER");
    // An emphasis window that is empty is no window at all.
    expect(() =>
      authorChartAccentLabel(NL004_FRAGMENT_BOARD, {
        ...request,
        windows: { ...request.windows, emphasis: { start_frame: 132, end_frame: 132 } },
      }),
    ).toThrow("CHAIN_LABEL_NO_EMPHASIS_WINDOW");
  });
});

describe("the production authoring entry", () => {
  it("authors the selected node of the selected source into the board to publish", () => {
    const authored = authorChartAccentLabel(NL004_FRAGMENT_BOARD, {
      scene_id: NL004_CHAIN_SCENE_ID,
      source_ref: "source",
      group_id: NL004_ARGUMENT_GROUP_ID,
      layer_id: NL004_ARGUMENT_LAYER_ID,
      selected_layer_id: "art",
      windows: {
        show: { start_frame: 107, end_frame: 132 },
        emphasis: { start_frame: 132, end_frame: 232 },
      },
    });
    expect(authored.label.text).toBe("装备数量");
    expect(authored.label.group_id).toBe(NL004_ARGUMENT_GROUP_ID);
    expect(authored.layer.layer_id).toBe(NL004_ARGUMENT_LAYER_ID);
    expect(authored.layer.claim_ids).toEqual(["claim"]);
    expect(authored.windows).toEqual({
      show: { start_frame: 107, end_frame: 132 },
      emphasis: { start_frame: 132, end_frame: 232 },
    });
    // The board the entry returns is the candidate the fixture publishes, byte for byte.
    expect(authored.board).toEqual(NL004_AUTHORED_LABEL_BOARD);
  });

  it("refuses every selection it cannot carry out exactly", () => {
    const request = {
      scene_id: NL004_CHAIN_SCENE_ID,
      source_ref: "source",
      group_id: NL004_ARGUMENT_GROUP_ID,
      layer_id: NL004_ARGUMENT_LAYER_ID,
      selected_layer_id: "art",
      windows: {
        show: { start_frame: 107, end_frame: 132 },
        emphasis: { start_frame: 132, end_frame: 232 },
      },
    };
    expect(() => authorChartAccentLabel(NL004_FRAGMENT_BOARD, { ...request, scene_id: "scene-missing" })).toThrow(
      "CHAIN_LABEL_SCENE_NOT_FOUND",
    );
    expect(() => authorChartAccentLabel(NL004_FRAGMENT_BOARD, { ...request, layer_id: "question" })).toThrow(
      "CHAIN_LABEL_ROLE_NOT_DECLARED",
    );
    expect(() => authorChartAccentLabel(NL004_FRAGMENT_BOARD, { ...request, source_ref: "source-missing" })).toThrow(
      "CHAIN_LABEL_SOURCE_NOT_DECLARED",
    );
    expect(() => authorChartAccentLabel(NL004_FRAGMENT_BOARD, { ...request, group_id: "edge-ask-task" })).toThrow(
      "CHAIN_LABEL_NOT_LOCATABLE",
    );
    // A scene that already carries the role layer is not authored twice.
    expect(() => authorChartAccentLabel(NL004_AUTHORED_LABEL_BOARD, request)).toThrow(
      "CHAIN_LABEL_LAYER_ALREADY_AUTHORED",
    );
  });
});

describe("the candidate the production entry generates", () => {
  it("passes the production scene validation and the wire validator", () => {
    expect(() => checkExplainerScenes(NL004_AUTHORED_LABEL_BOARD)).not.toThrow();
    expect(() => validateAgentDefinition("ExplainerScene", NL004_AUTHORED_LABEL_SCENE)).not.toThrow();
  });

  it("keeps the base diagram's own bytes and every one of its alphas", () => {
    expect(CANDIDATE_EMBED.svg).toBe(ARCHIVED_EMBED.svg);
    expect(CANDIDATE_EMBED.output_sha256).toBe(ARCHIVED_EMBED.output_sha256);
    expect(CANDIDATE_EMBED.source_sha256).toBe(ARCHIVED_EMBED.source_sha256);
    expect(CANDIDATE_EMBED.reveal_group_ids).toEqual(ARCHIVED_EMBED.reveal_group_ids);
    const archived = compileExplainerScene(NL004_CHAIN_SCENE, 1920, 1080);
    const candidate = compileExplainerScene(NL004_AUTHORED_LABEL_SCENE, 1920, 1080);
    expect(archived).toContain("rgba(6,78,59,0.4)");
    expect(candidate).toContain("rgba(6,78,59,0.4)");
  });

  it("shows the label exactly once and leaves every other label of the base alone", () => {
    const archived = compileExplainerScene(NL004_CHAIN_SCENE, 1920, 1080);
    const candidate = compileExplainerScene(NL004_AUTHORED_LABEL_SCENE, 1920, 1080);
    expect(visibleTexts(archived).filter((text) => text.includes("装备数量"))).toHaveLength(1);
    expect(visibleTexts(candidate).filter((text) => text.includes("装备数量"))).toHaveLength(1);
    for (const text of ["任务条件", "保障能力", "先看造出多少", "还要问", "接着问"]) {
      expect(visibleTexts(candidate).filter((entry) => entry.includes(text))).toHaveLength(1);
    }
    // The base's own copy of the argument label is the one thing that is not drawn again.
    expect(visibleTexts(archived).some((text) => text.includes("data-node-label") && text.includes("装备数量"))).toBe(true);
    expect(visibleTexts(candidate).some((text) => text.includes("data-node-label") && text.includes("装备数量"))).toBe(false);
    expect(visibleTexts(candidate).some((text) => text.includes('data-layer="argument-label"'))).toBe(false);
    expect(candidate).toContain('data-layer="argument-label"');
  });

  it("leaves the archived scenes of the real board exactly as they were", () => {
    const expected: Record<string, string> = {
      "scene-nl004-p02": "173c801e432c8cad4e742a5cf226d0ffb3393a8a6198fe24cbfc6e46bf918225",
      "scene-nl004-p03": "707532a277e94040a32fc14649c30450d23829b32b8d4c0d4a3c56dbd888455a",
      "scene-nl004-p04-causal": "513c5068d889ad3c327d408339a1299a37913a79968cfe42216f5ff6f6a177a6",
      "scene-nl004-p04-concept": "f17160b48bc8594a916ff33bccff3a978895bf57067cc0f8875ba041020adc91",
    };
    for (const scene of NL004_FRAGMENT_BOARD.explainer_scenes ?? []) {
      expect(sha(compileExplainerScene(scene, 1920, 1080)), scene.scene_id).toBe(expected[scene.scene_id]);
    }
  });

  it("keeps every other scene, shot and cue of the real board unchanged", () => {
    const before = NL004_FRAGMENT_BOARD;
    const after = NL004_AUTHORED_LABEL_BOARD;
    expect(after.shots).toEqual(before.shots);
    expect(after.subtitle_cues).toEqual(before.subtitle_cues);
    expect(after.explainer_scenes?.filter((scene) => scene.scene_id !== NL004_CHAIN_SCENE_ID)).toEqual(
      before.explainer_scenes?.filter((scene) => scene.scene_id !== NL004_CHAIN_SCENE_ID),
    );
    expect(NL004_AUTHORED_LABEL_PROVENANCE.archived_board_sha256).toBe(
      NL004_FRAGMENT_PROVENANCE.source_storyboard_sha256,
    );
  });
});

describe("the local parameter read-back", () => {
  const target = {
    scene_id: NL004_CHAIN_SCENE_ID,
    layer_id: NL004_ARGUMENT_LAYER_ID,
    primitive_indices: [0],
  };
  it("recolours the authored label and nothing else", () => {
    const accented: Storyboard = applyWorkflowChartAccent(NL004_AUTHORED_LABEL_BOARD, target, "teal");
    expect(differingPaths(NL004_AUTHORED_LABEL_BOARD, accented)).toEqual([
      "$.explainer_scenes[2].layers[3].primitives[0].fill",
    ]);
    const before = compileExplainerScene(NL004_AUTHORED_LABEL_SCENE, 1920, 1080);
    const after = compileExplainerScene(
      accented.explainer_scenes!.find((scene) => scene.scene_id === NL004_CHAIN_SCENE_ID)!,
      1920,
      1080,
    );
    expect(before.split("\n").filter((line, index) => line !== after.split("\n")[index])).toHaveLength(1);
    expect(before).toContain('fill="#ffffff" text-anchor="middle">装备数量</text>');
    expect(after).toContain('fill="#6cd9ad" text-anchor="middle">装备数量</text>');
  });

  it("still refuses every layer that is not the declared role", () => {
    for (const layerId of ["readability-panel", "question", "art"]) {
      expect(() =>
        applyWorkflowChartAccent(
          NL004_AUTHORED_LABEL_BOARD,
          { scene_id: NL004_CHAIN_SCENE_ID, layer_id: layerId, primitive_indices: [0] },
          "teal",
        ),
      ).toThrow("The chart accent applies to the argument label layer of a conditional chain scene");
    }
  });

  it("refuses a role layer the scene does not highlight", () => {
    const scene = NL004_AUTHORED_LABEL_SCENE;
    const unhighlighted: ExplainerScene = {
      ...scene,
      reveal_steps: scene.reveal_steps.filter((step) => step.action !== "highlight"),
    };
    const board: Storyboard = {
      ...NL004_AUTHORED_LABEL_BOARD,
      explainer_scenes: NL004_AUTHORED_LABEL_BOARD.explainer_scenes!.map((entry) =>
        entry.scene_id === NL004_CHAIN_SCENE_ID ? unhighlighted : entry,
      ),
    };
    expect(() => applyWorkflowChartAccent(board, target, "teal")).toThrow(
      "The chart accent applies to the layer the conditional chain scene highlights",
    );
  });
});
