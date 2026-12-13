/**
 * The native conditional-chain candidate: the real causal diagram, authored.
 *
 * The only real `conditional_chain_v1` scene in this workspace keeps its nodes and its
 * connector edges inside an Archify `svg_group` embed, so no authored primitive of the
 * scene carries a node or relation label: the chart accent had nothing to reach and the
 * question label was not an answer either (MAIN's ruling: the question label alone is local
 * evidence, not an acceptance of the second diagram kind).
 *
 * This module builds the candidate the ruling asks for. It reuses
 *   - the repository's existing causal diagram source — the Archify SVG the real NL-004 run
 *     wrote, read back from the checked-in fragment, parsed with the repository's own XML
 *     parser (`saxes`, the parser the explainer source adapter already uses), and
 *   - the existing `ExplainerScene` contract and `compileExplainerScene` compiler: no new
 *     renderer, no new primitive kind, no new schema field.
 *
 * Everything the candidate draws is an authored primitive of the existing contract:
 * `rect` for a node plate, `text` for a node label, `text` for a relation label and
 * `polyline` for a connector. One of them — the label of the node the scene's question is
 * about — is the argument-participating label, and it is the only semantic layer the chart
 * accent may target.
 *
 * Geometry is the source's own: the Archify SVG is a nested `<svg>` with a viewBox and a
 * frame, so the mapping from SVG user units to the scene's centipixel canvas is the exact
 * linear transform the compiler would have applied to that embed. The one fidelity loss is
 * stated here rather than hidden: the contract's `fill` is a closed opaque hex, so a source
 * plate's `rgba(..., 0.4)` is authored as its own rgb.
 *
 * The archived source is not touched: the candidate is a new board, and the fragment this
 * module reads stays byte for byte as the real run wrote it.
 */

import { SaxesParser } from "saxes";
import type {
  ExplainerLayer,
  ExplainerRect,
  ExplainerReveal,
  ExplainerScene,
  ExplainerText,
  Storyboard,
} from "../../../src/contracts/agent-driven-types.js";
import { canonicalDigest } from "../../../src/host/creative/digest.js";
import {
  NL004_CHAIN_SCENE,
  NL004_CHAIN_SCENE_ID,
  NL004_FRAGMENT_BOARD,
  NL004_FRAGMENT_PROVENANCE,
} from "./nl004-causal-storyboard-fragment.js";

/* ------------------------------------------------------------------ the source */

/** The source-owned embed of the real chain scene: the causal diagram this candidate authors. */
const SOURCE_EMBED = (() => {
  const art = NL004_CHAIN_SCENE.layers.find((layer) => layer.layer_id === "art");
  const embed = art?.primitives.find((primitive) => primitive.kind === "svg_group");
  if (embed === undefined || embed.kind !== "svg_group") {
    throw new Error("the real chain scene must carry its causal diagram as an svg_group embed");
  }
  return embed;
})();

type SvgNode = {
  name: string;
  attributes: Record<string, string>;
  children: SvgNode[];
  text: string;
};

/** The repository's own static XML parser, used here exactly as the source adapter uses it. */
function parseSvg(source: string): SvgNode {
  const stack: SvgNode[] = [];
  let root: SvgNode | undefined;
  const parser = new SaxesParser({ xmlns: false });
  parser.on("opentag", (tag) => {
    const node: SvgNode = { name: tag.name, attributes: {}, children: [], text: "" };
    for (const [key, value] of Object.entries(tag.attributes)) node.attributes[key] = value;
    const parent = stack.at(-1);
    if (parent === undefined) {
      if (root !== undefined) throw new Error("the causal diagram source must have one root element");
      root = node;
    } else {
      parent.children.push(node);
    }
    stack.push(node);
  });
  parser.on("text", (value) => {
    const node = stack.at(-1);
    if (node !== undefined) node.text += value;
  });
  parser.on("closetag", () => {
    stack.pop();
  });
  parser.write(source).close();
  if (root === undefined) throw new Error("the causal diagram source must have one root element");
  return root;
}

function descendants(node: SvgNode, name: string): SvgNode[] {
  const found: SvgNode[] = [];
  const walk = (current: SvgNode): void => {
    for (const child of current.children) {
      if (child.name === name) found.push(child);
      walk(child);
    }
  };
  walk(node);
  return found;
}

const ROOT = parseSvg(SOURCE_EMBED.svg);

/** The source's own nested-viewport frame: a viewBox and the rectangle it is placed in. */
const VIEW_BOX = (ROOT.attributes["viewBox"] ?? "").split(/[ ,]+/).map(Number);
if (VIEW_BOX.length !== 4 || VIEW_BOX.some((value) => !Number.isFinite(value))) {
  throw new Error("the causal diagram source must carry a numeric viewBox");
}
const FRAME = {
  x: Number(ROOT.attributes["x"] ?? "0"),
  y: Number(ROOT.attributes["y"] ?? "0"),
  width: Number(ROOT.attributes["width"] ?? "0"),
  height: Number(ROOT.attributes["height"] ?? "0"),
};
/**
 * The source is a nested `<svg>` with no `preserveAspectRatio`, so it is placed by the
 * default `xMidYMid meet`: one uniform scale, the smaller of the two, centred in the frame.
 * Every length of the source — position, size, font size, stroke width — is scaled by it.
 */
const SCALE = Math.min(FRAME.width / VIEW_BOX[2]!, FRAME.height / VIEW_BOX[3]!);
const ORIGIN = {
  x: FRAME.x + (FRAME.width - VIEW_BOX[2]! * SCALE) / 2,
  y: FRAME.y + (FRAME.height - VIEW_BOX[3]! * SCALE) / 2,
};

/** SVG user units to the scene's centipixel canvas — the transform the compiler applies. */
const X = (user: number): number => Math.round((ORIGIN.x + (user - VIEW_BOX[0]!) * SCALE) * 100);
const Y = (user: number): number => Math.round((ORIGIN.y + (user - VIEW_BOX[1]!) * SCALE) * 100);
const LENGTH = (user: number): number => Math.round(user * SCALE * 100);

/** The contract's fill is a closed opaque hex; a source plate's alpha is dropped, once. */
function hexFill(value: string): string {
  const rgba = /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/.exec(value);
  if (rgba === null) return value.toLowerCase();
  const part = (index: number): string => Number(rgba[index]).toString(16).padStart(2, "0");
  return `#${part(1)}${part(2)}${part(3)}`;
}

function numberAttribute(node: SvgNode, name: string): number {
  const value = Number(node.attributes[name]);
  if (!Number.isFinite(value)) throw new Error(`the causal diagram source must carry a numeric ${name}`);
  return value;
}

/* ------------------------------------------------------------------- the nodes */

export interface NativeChainNode {
  /** The source's group id, e.g. `node-production`. */
  group_id: string;
  /** The source's node id, e.g. `production`. */
  node_id: string;
  /** The node's own label — the argument-participating text when `node_id` is the argument. */
  label: string;
  /** The node's secondary line. */
  sublabel: string;
  plate: ExplainerRect;
  label_text: ExplainerText;
  sublabel_text: ExplainerText;
}

function readNode(group: SvgNode): NativeChainNode {
  const plate = descendants(group, "rect").find((rect) => (rect.attributes["class"] ?? "").includes("c-backend"));
  const texts = descendants(group, "text");
  const label = texts.find((text) => (text.attributes["class"] ?? "").includes("t-primary"));
  const sublabel = texts.find((text) => (text.attributes["class"] ?? "").includes("t-muted"));
  if (plate === undefined || label === undefined || sublabel === undefined) {
    throw new Error(`the causal diagram node ${group.attributes["id"]} must carry a plate and two labels`);
  }
  return {
    group_id: group.attributes["id"]!,
    node_id: group.attributes["data-node-id"]!,
    label: label.text.trim(),
    sublabel: sublabel.text.trim(),
    plate: {
      kind: "rect",
      x: X(numberAttribute(plate, "x")),
      y: Y(numberAttribute(plate, "y")),
      width: LENGTH(numberAttribute(plate, "width")),
      height: LENGTH(numberAttribute(plate, "height")),
      fill: hexFill(plate.attributes["fill"] ?? "#000000"),
    },
    label_text: {
      kind: "text",
      x: X(numberAttribute(label, "x")),
      y: Y(numberAttribute(label, "y")),
      font_size: LENGTH(numberAttribute(label, "font-size")),
      text: label.text.trim(),
      fill: hexFill(label.attributes["fill"] ?? "#ffffff"),
      anchor: label.attributes["text-anchor"] === "middle" ? "middle" : "start",
    },
    sublabel_text: {
      kind: "text",
      x: X(numberAttribute(sublabel, "x")),
      y: Y(numberAttribute(sublabel, "y")),
      font_size: LENGTH(numberAttribute(sublabel, "font-size")),
      text: sublabel.text.trim(),
      fill: hexFill(sublabel.attributes["fill"] ?? "#94a3b8"),
      anchor: sublabel.attributes["text-anchor"] === "middle" ? "middle" : "start",
    },
  };
}

export interface NativeChainRelation {
  group_id: string;
  edge_id: string;
  from_node: string;
  to_node: string;
  label: string;
  connector: { kind: "polyline"; points: Array<[number, number]>; stroke: string; stroke_width: number };
  chip: ExplainerRect;
  label_text: ExplainerText;
}

function readRelation(group: SvgNode): NativeChainRelation {
  const path = descendants(group, "path")[0];
  const chip = descendants(group, "rect").find((rect) => (rect.attributes["class"] ?? "").includes("c-mask"));
  const label = descendants(group, "text")[0];
  if (path === undefined || chip === undefined || label === undefined) {
    throw new Error(`the causal diagram relation ${group.attributes["id"]} must carry a path, a chip and a label`);
  }
  const points = (path.attributes["data-composition-points"] ?? "")
    .split(";")
    .map((pair) => pair.split(",").map(Number))
    .filter((pair): pair is [number, number] => pair.length === 2 && pair.every((value) => Number.isFinite(value)))
    .map(([userX, userY]) => [X(userX), Y(userY)] as [number, number]);
  if (points.length < 2) throw new Error(`the causal diagram relation ${group.attributes["id"]} must carry its points`);
  return {
    group_id: group.attributes["id"]!,
    edge_id: path.attributes["data-edge-id"]!,
    from_node: path.attributes["data-edge-from"]!,
    to_node: path.attributes["data-edge-to"]!,
    label: label.text.trim(),
    connector: {
      kind: "polyline",
      points,
      stroke: hexFill(path.attributes["stroke"] ?? "#64748b"),
      stroke_width: LENGTH(numberAttribute(path, "stroke-width")),
    },
    chip: {
      kind: "rect",
      x: X(numberAttribute(chip, "x")),
      y: Y(numberAttribute(chip, "y")),
      width: LENGTH(numberAttribute(chip, "width")),
      height: LENGTH(numberAttribute(chip, "height")),
      fill: hexFill(chip.attributes["fill"] ?? "#0f172a"),
    },
    label_text: {
      kind: "text",
      x: X(numberAttribute(label, "x")),
      y: Y(numberAttribute(label, "y")),
      font_size: LENGTH(numberAttribute(label, "font-size")),
      text: label.text.trim(),
      fill: hexFill(label.attributes["fill"] ?? "#94a3b8"),
      anchor: label.attributes["text-anchor"] === "middle" ? "middle" : "start",
    },
  };
}

const NODE_GROUPS = ROOT.children.filter((child) => (child.attributes["id"] ?? "").startsWith("node-"));
const RELATION_GROUPS = ROOT.children.filter((child) => (child.attributes["id"] ?? "").startsWith("edge-"));
const NODES: NativeChainNode[] = NODE_GROUPS.map(readNode);
const RELATIONS: NativeChainRelation[] = RELATION_GROUPS.map(readRelation);

/* ------------------------------------------------------- the semantic decision */

/**
 * The node the scene's question is about. The question asks 多一件装备，就多一分胜算吗？ and
 * this node's label is 装备数量 — the one node whose label actually takes part in the
 * argument. The other two nodes and the two relation labels are reading-order prompts, so
 * the candidate's accent target is this node's label and nothing else.
 */
export const NL004_ARGUMENT_NODE_ID = "production";
/** The semantic layer the chain accent may target. */
export const NL004_ARGUMENT_LAYER_ID = "argument-label";

const ARGUMENT_NODE = NODES.find((node) => node.node_id === NL004_ARGUMENT_NODE_ID);
if (ARGUMENT_NODE === undefined) throw new Error("the causal diagram must carry its argument node");

/** The real scene's own authored layers: the backdrop panel and the question label. */
const BACKDROP_LAYER = NL004_CHAIN_SCENE.layers.find((layer) => layer.layer_id === "readability-panel");
const QUESTION_LAYER = NL004_CHAIN_SCENE.layers.find((layer) => layer.layer_id === "question");
if (BACKDROP_LAYER === undefined || QUESTION_LAYER === undefined) {
  throw new Error("the real chain scene must carry its backdrop and its question layer");
}
const CLAIM_ID = NL004_CHAIN_SCENE.claims[0]!.claim_id;

/* ------------------------------------------------------------- the scene spec */

const layers: ExplainerLayer[] = [
  { layer_id: "scene-backdrop", claim_ids: [CLAIM_ID], primitives: structuredClone(BACKDROP_LAYER.primitives) },
  { layer_id: "chain-question", claim_ids: [CLAIM_ID], primitives: structuredClone(QUESTION_LAYER.primitives) },
];

for (const node of NODES) {
  if (node.node_id === NL004_ARGUMENT_NODE_ID) {
    // The argument node's plate and its secondary line stay ordinary authored primitives;
    // only its label carries the argument, so only its label is its own semantic layer.
    layers.push({
      layer_id: `node-${node.node_id}`,
      claim_ids: [CLAIM_ID],
      primitives: [structuredClone(node.plate), structuredClone(node.sublabel_text)],
    });
    layers.push({
      layer_id: NL004_ARGUMENT_LAYER_ID,
      claim_ids: [CLAIM_ID],
      primitives: [structuredClone(node.label_text)],
    });
    continue;
  }
  layers.push({
    layer_id: `node-${node.node_id}`,
    claim_ids: [CLAIM_ID],
    primitives: [
      structuredClone(node.plate),
      structuredClone(node.label_text),
      structuredClone(node.sublabel_text),
    ],
  });
}

for (const relation of RELATIONS) {
  layers.push({
    layer_id: `relation-${relation.edge_id}`,
    claim_ids: [CLAIM_ID],
    primitives: [
      structuredClone(relation.connector),
      structuredClone(relation.chip),
      structuredClone(relation.label_text),
    ],
  });
}

/**
 * The candidate keeps the real scene's timeline. Each step of the source reveal plan is
 * re-pointed at the layer that now carries that authored element, so the nodes and the
 * connectors appear when the embedded diagram showed them.
 */
function layerForGroup(groupId: string): string[] {
  if (groupId.startsWith("node-")) {
    const node = NODES.find((candidate) => candidate.group_id === groupId);
    if (node === undefined) throw new Error(`the causal diagram must carry the node ${groupId}`);
    return node.node_id === NL004_ARGUMENT_NODE_ID
      ? [`node-${node.node_id}`, NL004_ARGUMENT_LAYER_ID]
      : [`node-${node.node_id}`];
  }
  const relation = RELATIONS.find((candidate) => candidate.group_id === groupId);
  if (relation === undefined) throw new Error(`the causal diagram must carry the relation ${groupId}`);
  return [`relation-${relation.edge_id}`];
}

/**
 * A layer-level reveal step of the candidate. The source scene's steps only ever show or draw
 * a group of its embed; a step the candidate cannot express as an authored layer (a translate or
 * a unit reveal of an embedded group) is refused rather than silently dropped.
 */
function layerStep(
  action: ExplainerReveal["action"],
  layerId: string,
  startFrame: number,
  endFrame: number,
): ExplainerReveal {
  if (action !== "show" && action !== "draw" && action !== "highlight") {
    throw new Error(`the causal scene cannot carry the reveal action ${action}`);
  }
  return { action, layer_id: layerId, start_frame: startFrame, end_frame: endFrame };
}

const steps: ExplainerScene["reveal_steps"] = [];
for (const step of NL004_CHAIN_SCENE.reveal_steps) {
  const groupId = step.group_id;
  if (groupId === undefined) {
    // A layer-level step of the source scene: the backdrop and the question are authored
    // layers of the candidate too. The embed's own step has no counterpart.
    if (step.layer_id === "readability-panel") {
      steps.push(layerStep(step.action, "scene-backdrop", step.start_frame, step.end_frame));
    }
    if (step.layer_id === "question") {
      steps.push(layerStep(step.action, "chain-question", step.start_frame, step.end_frame));
    }
    continue;
  }
  for (const layerId of layerForGroup(groupId)) {
    steps.push(layerStep(step.action, layerId, step.start_frame, step.end_frame));
  }
}

// The scene declares which layer the argument is about: the argument node's own window,
// from the end of its appearance to the end of the step that follows it.
const argumentStepIndex = steps.findIndex((step) => step.layer_id === NL004_ARGUMENT_LAYER_ID);
if (argumentStepIndex < 0) throw new Error("the candidate must show its argument label");
const argumentStep = steps[argumentStepIndex]!;
const followingStep = steps[argumentStepIndex + 1];
const highlight = {
  action: "highlight" as const,
  layer_id: NL004_ARGUMENT_LAYER_ID,
  start_frame: argumentStep.end_frame,
  end_frame: followingStep?.end_frame ?? argumentStep.end_frame,
};
steps.splice(argumentStepIndex + 1, 0, highlight);

export const NL004_NATIVE_CHAIN_SCENE: ExplainerScene = {
  scene_id: NL004_CHAIN_SCENE_ID,
  shot_id: NL004_CHAIN_SCENE.shot_id,
  paragraph_id: NL004_CHAIN_SCENE.paragraph_id,
  duration_frames: NL004_CHAIN_SCENE.duration_frames,
  fps: NL004_CHAIN_SCENE.fps,
  design_width: NL004_CHAIN_SCENE.design_width,
  design_height: NL004_CHAIN_SCENE.design_height,
  recipe: NL004_CHAIN_SCENE.recipe,
  coordinate_unit: NL004_CHAIN_SCENE.coordinate_unit,
  sources: structuredClone(NL004_CHAIN_SCENE.sources),
  claims: structuredClone(NL004_CHAIN_SCENE.claims),
  layers,
  reveal_steps: steps,
  ...(NL004_CHAIN_SCENE.timing_binding === undefined
    ? {}
    : { timing_binding: structuredClone(NL004_CHAIN_SCENE.timing_binding) }),
};

/**
 * The candidate board: the real board with the chain scene authored natively. Every other
 * scene, shot and cue of the real board is the archived one, byte for byte.
 */
export const NL004_NATIVE_CHAIN_BOARD: Storyboard = {
  ...structuredClone(NL004_FRAGMENT_BOARD),
  explainer_scenes: NL004_FRAGMENT_BOARD.explainer_scenes!.map((scene) =>
    scene.scene_id === NL004_CHAIN_SCENE_ID ? NL004_NATIVE_CHAIN_SCENE : scene,
  ),
};

export const NL004_NATIVE_CHAIN_PROVENANCE = {
  source_artifact: NL004_FRAGMENT_PROVENANCE.source_artifact,
  source_artifact_sha256: NL004_FRAGMENT_PROVENANCE.source_artifact_sha256,
  source_scene_id: NL004_CHAIN_SCENE_ID,
  source_scene_sha256: NL004_FRAGMENT_PROVENANCE.scene_sha256[NL004_CHAIN_SCENE_ID],
  source_svg_sha256: SOURCE_EMBED.output_sha256,
  source_backend: SOURCE_EMBED.backend,
  source_view_box: VIEW_BOX,
  source_frame: FRAME,
  source_scale: SCALE,
  source_origin: ORIGIN,
  nodes: NODES.map((node) => ({
    group_id: node.group_id,
    node_id: node.node_id,
    label: node.label,
    sublabel: node.sublabel,
    plate: node.plate,
    label_text: node.label_text,
  })),
  relations: RELATIONS.map((relation) => ({
    group_id: relation.group_id,
    edge_id: relation.edge_id,
    from_node: relation.from_node,
    to_node: relation.to_node,
    label: relation.label,
    connector: relation.connector,
  })),
  argument_node_id: NL004_ARGUMENT_NODE_ID,
  argument_label: ARGUMENT_NODE.label,
  argument_layer_id: NL004_ARGUMENT_LAYER_ID,
  question: QUESTION_LAYER.primitives[0]?.kind === "text" ? QUESTION_LAYER.primitives[0].text : "",
  candidate_scene_sha256: canonicalDigest(NL004_NATIVE_CHAIN_SCENE),
  candidate_board_sha256: canonicalDigest(NL004_NATIVE_CHAIN_BOARD),
  archived_board_sha256: canonicalDigest(NL004_FRAGMENT_BOARD),
};
