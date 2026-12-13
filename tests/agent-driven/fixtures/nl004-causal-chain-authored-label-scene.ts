/**
 * The authored-label candidate for the real conditional chain scene.
 *
 * The real NL-004 chain scene keeps its whole causal diagram inside one Archify `svg_group`
 * embed, so no authored primitive of it holds a node or relation label. This candidate is the
 * way the chart accent reaches that diagram without touching it: the base diagram keeps every
 * byte of its geometry and every alpha, and the one label that actually takes part in the
 * argument — the node the scene's own question is about — is authored as an ordinary `text`
 * primitive of the existing contract, in the explicit semantic role layer `argument-label`.
 *
 * The candidate is produced by the production authoring entry, `authorChartAccentLabel`: the
 * author names the scene, the source and the node, and the entry reads the label out of that
 * source through the source adapter (using the source's own `data-node-label` marker), writes
 * it into the windows the caller gives it — the entrance of the selected layer and the window
 * the author pointed at — and returns the board to publish. Nothing of the label is written by
 * hand here, and the source's own copy of that one element is left out of the rendering by the
 * scene compiler, so the label is shown exactly once.
 *
 * The archived fragment is not touched: the candidate is a new board and the fragment stays
 * byte for byte as the real run wrote it.
 */

import type { ExplainerScene, Storyboard } from "../../../src/contracts/agent-driven-types.js";
import { canonicalDigest } from "../../../src/host/creative/digest.js";
import { authorChartAccentLabel } from "../../../src/host/render/explainer-causal-label.js";
import {
  NL004_CHAIN_SCENE,
  NL004_CHAIN_SCENE_ID,
  NL004_FRAGMENT_BOARD,
  NL004_FRAGMENT_PROVENANCE,
} from "./nl004-causal-storyboard-fragment.js";

/** The source's own group of the node the scene's question is about. */
export const NL004_ARGUMENT_GROUP_ID = "node-production";
/** The explicit semantic role layer the chart accent may target in a chain scene. */
export const NL004_ARGUMENT_LAYER_ID = "argument-label";

const ART_LAYER = NL004_CHAIN_SCENE.layers.find((layer) => layer.layer_id === "art");
const EMBED = ART_LAYER?.primitives.find((primitive) => primitive.kind === "svg_group");
if (EMBED === undefined || EMBED.kind !== "svg_group") {
  throw new Error("the real chain scene must carry its causal diagram as an svg_group embed");
}

/**
 * The windows of the archived sample's own node, frozen.
 *
 * The archived chain scene has no highlight of its own: the entrance of the group is the show
 * step of the `art` layer (107–132), and the window that follows it in that plan is 132–232.
 * The authoring entry writes the windows it is given — the entrance of the selected layer and
 * the window the author pointed at — so the frozen candidate is written with exactly these two.
 */
const FROZEN_WINDOWS = {
  show: { start_frame: 107, end_frame: 132 },
  emphasis: { start_frame: 132, end_frame: 232 },
};

/**
 * The candidate: the production authoring entry, given the real board, the node the author
 * selected and the windows the label is written into.
 */
const AUTHORED = authorChartAccentLabel(NL004_FRAGMENT_BOARD, {
  scene_id: NL004_CHAIN_SCENE_ID,
  source_ref: EMBED.source_ref,
  group_id: NL004_ARGUMENT_GROUP_ID,
  layer_id: NL004_ARGUMENT_LAYER_ID,
  selected_layer_id: ART_LAYER!.layer_id,
  windows: FROZEN_WINDOWS,
});

export const NL004_AUTHORED_LABEL_SCENE: ExplainerScene = AUTHORED.scene;

/**
 * The candidate board: the real board with the chain scene carrying one authored causal label.
 * Every other scene, shot and cue of the real board is the archived one, byte for byte.
 */
export const NL004_AUTHORED_LABEL_BOARD: Storyboard = AUTHORED.board;

export const NL004_AUTHORED_LABEL_PROVENANCE = {
  source_artifact: NL004_FRAGMENT_PROVENANCE.source_artifact,
  source_artifact_sha256: NL004_FRAGMENT_PROVENANCE.source_artifact_sha256,
  source_scene_id: NL004_CHAIN_SCENE_ID,
  source_scene_sha256: NL004_FRAGMENT_PROVENANCE.scene_sha256[NL004_CHAIN_SCENE_ID],
  source_svg_sha256: EMBED.output_sha256,
  source_backend: EMBED.backend,
  argument_group_id: NL004_ARGUMENT_GROUP_ID,
  argument_layer_id: NL004_ARGUMENT_LAYER_ID,
  argument_source_ref: EMBED.source_ref,
  argument_label: AUTHORED.label.text,
  argument_label_primitive: AUTHORED.label.primitive,
  label_windows: AUTHORED.windows,
  candidate_scene_sha256: canonicalDigest(NL004_AUTHORED_LABEL_SCENE),
  candidate_board_sha256: canonicalDigest(NL004_AUTHORED_LABEL_BOARD),
  archived_board_sha256: canonicalDigest(NL004_FRAGMENT_BOARD),
};
