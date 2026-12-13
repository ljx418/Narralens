/**
 * The production authoring of a conditional chain scene's argument label.
 *
 * The second diagram kind keeps its diagram inside a source-owned embed — the real NL-004 chain
 * scene carries an Archify `svg_group` — so no authored primitive of that scene holds a node
 * label, and the chart accent has nothing it may reach. The author names the node the argument
 * is about in the scene's own reveal plan: the plan highlights one group of one embed, and that
 * group is the source's own node. This module is the completion of that selection.
 *
 * Two rules hold the authoring to the source:
 *   - the node is named by the source's own group, never by a wording. The source's own marked
 *     text is verified to be unique for that group, and no text of any other embed and no
 *     ordinary text of the same wording is ever touched;
 *   - the source's own bytes, geometry and alpha are never touched. The label is added as a new
 *     authored primitive of the existing contract, and the scene compiler leaves the source's own
 *     copy of that one element out of the rendering, so the label is shown exactly once.
 *
 * **This module is the one place where the decision is made.** A scene may be completed or it
 * may not, and the reasons live here, not in the writer and not in the publication path:
 *
 *   - the completion is an exception, publication as the author wrote it is the default. A board
 *     that cannot be completed is published byte for byte as it came in;
 *   - a board may only be completed when it is legal in BOTH readings: the closed wire
 *     validator of the contract and the semantic checker of the scene compiler. The publication
 *     path checks the wire only, and it checks the result after the completion has run, so a
 *     semantically broken board would be published today, and a board at capacity would be
 *     pushed over the contract and take the whole publication down with it. The input and the
 *     produced board are therefore both checked here, before anything is written;
 *   - the label is emphasised in the author's OWN window — the frames the author pointed at —
 *     and it enters with the group of the layer the author selected. A group id says which
 *     node, never when;
 *   - the capacity is the contract's: the produced scene is validated with the production wire
 *     validator, so no capacity is written into this module.
 *
 * The reasons are stable codes. They are Host-internal diagnostics: they never reach the
 * receipt and they never reach the contract.
 */

import type { ExplainerScene, ExplainerSvgGroup, Storyboard } from "../../contracts/agent-driven-types.js";
import { validateAgentDefinition } from "../../contracts/agent-driven-validator.js";
import { authorChartAccentLabel } from "./explainer-causal-label.js";
import { checkExplainerScenes } from "./explainer-scene-compiler.js";

/** The explicit semantic role a chain scene's argument label is authored into. */
export const CHAIN_ARGUMENT_LABEL_ROLE = "argument-label";

/** The source node the author of a chain scene selected. */
export interface ChainNodeSelection {
  /** The scene that carries the diagram. */
  readonly scene_id: string;
  /** The layer that carries the source embed the node belongs to. */
  readonly layer_id: string;
  /** The source's own reveal group of the node, e.g. `node-production`. */
  readonly group_id: string;
}

/** The label the completion authored for one selected source node. */
export interface AuthoredChainNode {
  /** The scene the label was authored into. */
  readonly scene_id: string;
  /** The selection the author made. */
  readonly selection: ChainNodeSelection;
  /** The source the node was read from. */
  readonly source_ref: string;
  /** The source's own group that declares the label. */
  readonly group_id: string;
  /** The label text, exactly as the source writes it. */
  readonly text: string;
}

/** Why one scene was not authored. The reason is stable and names the step that stopped it. */
export interface ChainAuthoringSkip {
  readonly scene_id: string;
  readonly reason: string;
}

export interface ChainAuthoringResult {
  /** The board to publish: the given board with every selected node authored into it. */
  readonly board: Storyboard;
  /** The labels this completion authored. */
  readonly authored: readonly AuthoredChainNode[];
  /** The scenes this completion left as their author wrote them. */
  readonly skipped: readonly ChainAuthoringSkip[];
  /** `enhance` when the board was changed, `as_is` when it was published as it came in. */
  readonly outcome: "enhance" | "as_is";
}

/**
 * The author's own selections: the nodes of the scene's own sources that its plan highlights.
 *
 * A highlight of a group is the author's act of pointing at one node of one embed. A highlight
 * of a whole layer says nothing about a node, and a plan that points at more than one node has
 * no single argument node: both are not selections. A plan that points at the same node twice
 * names it twice, and names it twice it is not one selection either.
 */
export function chainNodeSelections(scene: ExplainerScene): ChainNodeSelection[] {
  if (scene.recipe !== "conditional_chain_v1") return [];
  const selections: ChainNodeSelection[] = [];
  for (const step of scene.reveal_steps ?? []) {
    if (step.action !== "highlight" || step.group_id === undefined) continue;
    selections.push({
      scene_id: scene.scene_id,
      layer_id: step.layer_id,
      group_id: step.group_id,
    });
  }
  return selections;
}

/**
 * The source a selected node belongs to: the one embed of the scene that carries the selected
 * group, and it has to be the embed of the layer the author selected.
 *
 * A group that more than one embed carries is not one source node, and an embed of another
 * layer is not the node the author selected either: in both cases the entrance of the label
 * would come from a place the author never pointed at.
 */
function sourceOfSelection(scene: ExplainerScene, selection: ChainNodeSelection): ExplainerSvgGroup | undefined {
  const carriers = scene.layers
    .flatMap((layer) => layer.primitives)
    .filter((primitive): primitive is ExplainerSvgGroup =>
      primitive.kind === "svg_group" && primitive.reveal_group_ids.includes(selection.group_id));
  if (carriers.length !== 1) return undefined;
  const embed = carriers[0]!;
  const layer = scene.layers.find((entry) => entry.layer_id === selection.layer_id);
  if (layer === undefined) return undefined;
  return layer.primitives.includes(embed) ? embed : undefined;
}

/**
 * Why the whole board may not be completed at all, or null when it may.
 *
 * Both readings are the production ones: the closed wire validator of the contract and the
 * semantic checker of the scene compiler — the same checker the native draft plan runs. A
 * board that is not legal in one of them is published as its author wrote it.
 */
function boardRefusalReason(board: Storyboard): string | null {
  try {
    validateAgentDefinition("Storyboard", board);
  } catch {
    return "CHAIN_LABEL_INPUT_NOT_WIRE_VALID";
  }
  try {
    checkExplainerScenes(board);
  } catch {
    return "CHAIN_LABEL_INPUT_NOT_SEMANTICALLY_VALID";
  }
  return null;
}

/** The outcome of one scene: either the board with that scene completed, or the reason. */
type SceneOutcome =
  | { readonly kind: "authored"; readonly board: Storyboard; readonly node: AuthoredChainNode }
  | { readonly kind: "skipped"; readonly reason: string };

/** A reason is a stable code; anything else is an unexpected failure of the completion. */
function stableReason(error: unknown): string {
  const message = error instanceof Error ? error.message : "";
  return /^[A-Z][A-Z0-9_]{0,63}$/.test(message) ? message : "CHAIN_LABEL_AUTHORING_FAILED";
}

/**
 * Completes one chain scene, or refuses it with the reason why.
 *
 * The order of the criteria is the order of the questions: is there a selection at all, is it
 * one, does it bind to one layer, what are its windows, can it be written, does the written
 * board still fit the contract, and is the written board legal in both readings.
 */
function authorChainScene(board: Storyboard, scene: ExplainerScene): SceneOutcome {
  const selections = chainNodeSelections(scene);
  if (selections.length === 0) return { kind: "skipped", reason: "no_node_selected" };
  if (selections.length > 1) return { kind: "skipped", reason: "several_nodes_selected" };
  const selection = selections[0]!;

  // The node has to be the one embed of the layer the author selected.
  const embed = sourceOfSelection(scene, selection);
  if (embed === undefined) return { kind: "skipped", reason: "CHAIN_LABEL_GROUP_NOT_IN_SELECTED_LAYER" };

  // The windows are the author's own: the entrance is the show step of the selected layer and
  // the emphasis is the window of the author's own highlight of that node.
  const steps = scene.reveal_steps ?? [];
  const highlight = steps.find((step) =>
    step.action === "highlight" &&
    step.layer_id === selection.layer_id &&
    step.group_id === selection.group_id);
  const entrance = steps.find((step) =>
    step.action !== "highlight" &&
    step.layer_id === selection.layer_id &&
    step.group_id === selection.group_id);
  if (highlight === undefined) return { kind: "skipped", reason: "CHAIN_LABEL_GROUP_NOT_IN_SELECTED_LAYER" };
  if (entrance === undefined) return { kind: "skipped", reason: "CHAIN_LABEL_GROUP_NOT_REVEALED" };
  const windows = {
    show: { start_frame: entrance.start_frame, end_frame: entrance.end_frame },
    emphasis: { start_frame: highlight.start_frame, end_frame: highlight.end_frame },
  };

  let written: ReturnType<typeof authorChartAccentLabel>;
  try {
    written = authorChartAccentLabel(board, {
      scene_id: selection.scene_id,
      source_ref: embed.source_ref,
      group_id: selection.group_id,
      layer_id: CHAIN_ARGUMENT_LABEL_ROLE,
      selected_layer_id: selection.layer_id,
      windows,
    });
  } catch (error) {
    return { kind: "skipped", reason: stableReason(error) };
  }

  // The capacity is the contract's: the produced scene goes through the production wire
  // validator, so the limits are the ones the schema carries and not the ones written here.
  try {
    validateAgentDefinition("ExplainerScene", written.scene);
  } catch {
    return { kind: "skipped", reason: "CHAIN_LABEL_NO_CAPACITY" };
  }

  // The produced board is legal in both readings before it is published: the scene the
  // completion wrote has to pass the semantic checker as well.
  try {
    checkExplainerScenes(written.board);
  } catch {
    return { kind: "skipped", reason: "CHAIN_LABEL_OUTPUT_NOT_VALID" };
  }

  return {
    kind: "authored",
    board: written.board,
    node: {
      scene_id: selection.scene_id,
      selection,
      source_ref: embed.source_ref,
      group_id: written.label.group_id,
      text: written.label.text,
    },
  };
}

/**
 * Authors the argument label of every chain scene that selects one source node.
 *
 * The board that comes back is the board to publish: the selected label is authored into the
 * explicit semantic role layer, with the geometry, the size and the colour the source itself
 * gave it, and the scene's own plan gains the label's appearance and its emphasis. Every other
 * scene, layer, primitive, byte and alpha of the board is the author's own.
 *
 * The completion never refuses a publication: a scene it cannot complete is reported in
 * `skipped` and left exactly as it was, and a board it cannot complete at all is returned
 * unchanged, byte for byte.
 */
export function authorChainNodeLabels(board: Storyboard): ChainAuthoringResult {
  const scenes = board.explainer_scenes ?? [];
  const chainScenes = scenes.filter((scene) => scene.recipe === "conditional_chain_v1");
  if (chainScenes.length === 0) return { board, authored: [], skipped: [], outcome: "as_is" };

  // The board has to be legal in both readings before any scene of it is completed.
  const refusal = boardRefusalReason(board);
  if (refusal !== null) {
    return {
      board,
      authored: [],
      skipped: chainScenes.map((scene) => ({ scene_id: scene.scene_id, reason: refusal })),
      outcome: "as_is",
    };
  }

  let produced = board;
  const authored: AuthoredChainNode[] = [];
  const skipped: ChainAuthoringSkip[] = [];
  for (const scene of chainScenes) {
    const outcome = authorChainScene(produced, scene);
    if (outcome.kind === "authored") {
      produced = outcome.board;
      authored.push(outcome.node);
    } else {
      skipped.push({ scene_id: scene.scene_id, reason: outcome.reason });
    }
  }
  return { board: produced, authored, skipped, outcome: authored.length > 0 ? "enhance" : "as_is" };
}
