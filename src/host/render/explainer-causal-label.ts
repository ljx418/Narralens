/**
 * The authored causal label of a conditional chain scene.
 *
 * The second diagram kind keeps its diagram inside a source-owned embed — the real NL-004 chain
 * scene carries an Archify `svg_group` — so no authored primitive of that scene holds a node or
 * relation label, and the chart accent has nothing it may reach. This module is the narrow way
 * out that keeps the source's own diagram intact:
 *
 *   - the source declares its own labels (`data-node-label` on a group, the same marker on the
 *     text element that shows it), and `adaptExplainerSource` reads them out with their own
 *     geometry, so a label is located by the source's own semantics and not by guessing at an
 *     arbitrary SVG;
 *   - the label is then authored as an ordinary `text` primitive of the existing contract, in
 *     an explicit semantic role layer, so it is editable and its colour is its own;
 *   - the scene compiler leaves the source's own copy of that one text out of the rendering, so
 *     the label is shown exactly once. The stored source bytes, every other geometry and every
 *     alpha of the diagram are untouched.
 *
 * There is no new renderer, no new primitive kind and no new schema field: an authored label is
 * the contract's own `text` primitive, and the role is the layer id the semantic whitelist names.
 */

import type { ExplainerLayer, ExplainerReveal, ExplainerScene, ExplainerSvgGroup, Storyboard } from "../../contracts/agent-driven-types.js";
import { EXPLAINER_SEMANTIC_ROLE_LAYERS } from "../creative/explainer-semantic-roles.js";
import { adaptExplainerSource, type AdaptedExplainerLabel } from "./explainer-source-adapter.js";

export interface CausalLabelRequest {
  /** The source's own reveal group that carries the label, e.g. `node-production`. */
  readonly group_id: string;
  /** The explicit semantic role layer the label is authored into, e.g. `argument-label`. */
  readonly layer_id: string;
  /** The claims the authored layer carries. */
  readonly claim_ids: readonly string[];
}

export interface AuthoredCausalLabel {
  readonly layer: ExplainerLayer;
  readonly label: AdaptedExplainerLabel;
}

/**
 * Authors the label the source itself declares into an explicit semantic role layer.
 *
 * The label is not invented here: its text, position, size and fill are the source's own, read
 * through the source adapter. A group that does not name exactly one label, or a role outside
 * the semantic whitelist, is refused rather than approximated.
 */
export function authorCausalLabelLayer(embed: ExplainerSvgGroup, request: CausalLabelRequest): AuthoredCausalLabel {
  if (!EXPLAINER_SEMANTIC_ROLE_LAYERS.has(request.layer_id)) {
    throw new Error("CAUSAL_LABEL_ROLE_NOT_DECLARED");
  }
  const adapted = adaptExplainerSource(embed, `causal-label-${request.layer_id}`);
  const matches = adapted.labels.filter((label) => label.group_id === request.group_id);
  if (matches.length !== 1) {
    throw new Error("CAUSAL_LABEL_NOT_LOCATABLE");
  }
  const label = matches[0]!;
  return {
    layer: {
      layer_id: request.layer_id,
      claim_ids: [...request.claim_ids],
      primitives: [label.primitive],
    },
    label,
  };
}

/**
 * The explicit selection of one source node to author as the scene's own label.
 *
 * The selection names a source and a node, never a wording: the source id says which of the
 * scene's own sources the label comes from, and the group id says which of that source's own
 * reveal groups declares it. The author chooses the node; the production code reads it out of
 * the source and never guesses at it.
 *
 * The windows come with the selection, and they are the caller's. The emphasis window is the
 * author's own highlight of that node — the frames the author actually pointed at — and the
 * entrance is the show step of the layer the author selected. A group id says *which* node,
 * never *when*: this entry writes the windows it is given and refuses the ones that do not
 * belong to the selected layer.
 */
export interface ChartAccentLabelRequest {
  /** The scene that carries the causal diagram. */
  readonly scene_id: string;
  /** The scene's own source id of the embed the label is read from. */
  readonly source_ref: string;
  /** The source's own reveal group that declares the label, e.g. `node-production`. */
  readonly group_id: string;
  /** The explicit semantic role layer the label is authored into, e.g. `argument-label`. */
  readonly layer_id: string;
  /** The layer the author selected: the entrance of the label comes from this layer. */
  readonly selected_layer_id: string;
  /** The windows the label is written into: its entrance and its emphasis. */
  readonly windows: CausalLabelWindows;
}

export interface AuthoredChartAccentLabel {
  /** The board to publish: the given board with the label authored into its chain scene. */
  readonly board: Storyboard;
  /** The scene the label was authored into. */
  readonly scene: ExplainerScene;
  /** The authored layer, in the explicit semantic role. */
  readonly layer: ExplainerLayer;
  /** The label as the source itself declares it. */
  readonly label: AdaptedExplainerLabel;
  /** The windows the label appears in, taken from the scene's own reveal plan. */
  readonly windows: CausalLabelWindows;
}

/**
 * Authors the label of one explicitly selected source node into a published storyboard.
 *
 * This is the authoring entry of the chain scene: it takes the storyboard the author works on
 * and the node the author selected, and returns the storyboard to publish. The label is not
 * written by hand — its text, position, size and fill are the source's own, read through the
 * source adapter — and the appearance and emphasis windows come from the scene's own reveal
 * plan. The source's own copy of that one element is left out of the rendering by the scene
 * compiler, so the label is shown exactly once; every other element of the base diagram, and
 * every alpha of it, stays as the source wrote it.
 *
 * Every step that cannot be carried out exactly is refused rather than approximated: a role
 * outside the semantic whitelist, a source the scene does not declare, a source that is not
 * carried by exactly one embed, a group that does not name exactly one label, a source no
 * claim of the scene is bound to, and a node whose emphasis window is empty.
 */
export function authorChartAccentLabel(board: Storyboard, request: ChartAccentLabelRequest): AuthoredChartAccentLabel {
  const scene = board.explainer_scenes?.find((entry) => entry.scene_id === request.scene_id);
  if (scene === undefined) throw new Error("CHAIN_LABEL_SCENE_NOT_FOUND");
  if (scene.recipe !== "conditional_chain_v1") throw new Error("CHAIN_LABEL_SCENE_NOT_SUPPORTED");
  if (!EXPLAINER_SEMANTIC_ROLE_LAYERS.has(request.layer_id)) throw new Error("CHAIN_LABEL_ROLE_NOT_DECLARED");
  if (scene.layers.some((layer) => layer.layer_id === request.layer_id)) {
    throw new Error("CHAIN_LABEL_LAYER_ALREADY_AUTHORED");
  }
  if (!scene.sources.some((source) => source.source_id === request.source_ref)) {
    throw new Error("CHAIN_LABEL_SOURCE_NOT_DECLARED");
  }
  const embeds = scene.layers
    .flatMap((layer) => layer.primitives)
    .filter((primitive): primitive is ExplainerSvgGroup =>
      primitive.kind === "svg_group" && primitive.source_ref === request.source_ref);
  if (embeds.length !== 1) throw new Error("CHAIN_LABEL_SOURCE_NOT_UNIQUE");
  const adapted = adaptExplainerSource(embeds[0]!, `chain-label-${request.layer_id}`);
  const matches = adapted.labels.filter((label) => label.group_id === request.group_id);
  if (matches.length !== 1) throw new Error("CHAIN_LABEL_NOT_LOCATABLE");
  const label = matches[0]!;
  // The authored label carries the claims of its own source: that is the claim the label is
  // about, and it is what binds the label to this source and not to another one.
  const claim_ids = scene.claims.filter((claim) => claim.source_ids.includes(request.source_ref)).map((claim) => claim.claim_id);
  if (claim_ids.length === 0) throw new Error("CHAIN_LABEL_CLAIM_NOT_BOUND");
  // The entrance of the label is the show step of the SELECTED layer. A group that another
  // layer carries as well is not this node, so its entrance is not this layer's entrance.
  const steps: ExplainerReveal[] = [...(scene.reveal_steps ?? []).map((step) => structuredClone(step))];
  const entrance = steps.findIndex((step) =>
    step.layer_id === request.selected_layer_id &&
    step.group_id === request.group_id &&
    step.action !== "highlight");
  if (entrance < 0) throw new Error("CHAIN_LABEL_GROUP_NOT_IN_SELECTED_LAYER");
  const entranceStep = steps[entrance]!;
  if (entranceStep.start_frame !== request.windows.show.start_frame ||
      entranceStep.end_frame !== request.windows.show.end_frame) {
    throw new Error("CHAIN_LABEL_SHOW_WINDOW_NOT_IN_SELECTED_LAYER");
  }
  if (request.windows.emphasis.start_frame >= request.windows.emphasis.end_frame) {
    throw new Error("CHAIN_LABEL_NO_EMPHASIS_WINDOW");
  }
  const layer: ExplainerLayer = { layer_id: request.layer_id, claim_ids, primitives: [label.primitive] };
  // The label appears with the group it belongs to, and carries the argument after it. The
  // plan stays ordered by its own frames, so the reveal clock of the scene is unchanged.
  steps.splice(entrance + 1, 0, {
    action: "show",
    layer_id: request.layer_id,
    ...request.windows.show,
  });
  // Its emphasis is placed at its own frame, before every step that starts at that frame. The
  // author's own highlight of the selected node therefore stays the last one, and it is that
  // one the compiled page focuses: the label is emphasised, the diagram is not dimmed.
  const emphasisAt = steps.findIndex((step) => step.start_frame >= request.windows.emphasis.start_frame);
  steps.splice(emphasisAt < 0 ? steps.length : emphasisAt, 0, {
    action: "highlight",
    layer_id: request.layer_id,
    ...request.windows.emphasis,
  });
  const produced: ExplainerScene = {
    ...structuredClone(scene),
    layers: [...scene.layers.map((entry) => structuredClone(entry)), layer],
    reveal_steps: steps,
  };
  return {
    board: {
      ...structuredClone(board),
      explainer_scenes: board.explainer_scenes!.map((entry) =>
        entry.scene_id === request.scene_id ? produced : structuredClone(entry)),
    },
    scene: produced,
    layer,
    label,
    windows: request.windows,
  };
}

export interface CausalLabelWindows {
  /** The window in which the source's own group appears: the label appears with it. */
  readonly show: { readonly start_frame: number; readonly end_frame: number };
  /** The window in which the argument is emphasised: the author's own highlight of the
   * selected node, and nothing else. */
  readonly emphasis: { readonly start_frame: number; readonly end_frame: number };
}
