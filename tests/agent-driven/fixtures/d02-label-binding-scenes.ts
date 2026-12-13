/**
 * The two fidelity scenarios of D-02, round 4, as small synthetic scenes.
 *
 * The independent review found that the scene compiler decided what the source adapter leaves
 * out by the *wording* of the text the scene authors: every SVG embed of the scene was told to
 * leave out that wording, and the adapter removed every text of the source that carried it. So
 * a wording two embeds share lost both copies, and a plain text of the same wording inside one
 * embed lost its own copy as well.
 *
 * These scenes are the smallest ones that show both defects, and the one that shows the fixed
 * behaviour instead:
 *
 *   - `sameWordingInTwoEmbeds` — two embeds, each with its own marked label of the very same
 *     wording. The label the scene authors belongs to one of them; the other embed's copy is
 *     its own and must survive.
 *   - `plainSameWordingInOneEmbed` — one embed whose only text of that wording is an ordinary
 *     text, not a label the source declares. It is a different element and must survive.
 *   - `markedAndPlainSameWording` — one embed with a marked label *and* an ordinary text of the
 *     same wording. Only the marked element is the source's own copy of the authored label; the
 *     ordinary text is a different element and must survive.
 *
 * The geometry is computed with the production source adapter, so the authored text of the role
 * layer is the source's own label, exactly as the production authoring entry authors it.
 */

import { createHash } from "node:crypto";
import type { ExplainerScene, ExplainerSvgGroup, ExplainerText, Storyboard } from "../../../src/contracts/agent-driven-types.js";
import { adaptExplainerSource } from "../../../src/host/render/explainer-source-adapter.js";

const sha = (value: string): string => createHash("sha256").update(value, "utf8").digest("hex");

/** The wording every scenario shares. */
export const SCENARIO_WORDING = "装备数量";

const root = (body: string): string =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1920 1080" width="1920" height="1080">${body}</svg>`;

/** A reveal group whose own label the source declares, the way the Archify source does. */
const markedGroup = (id: string, text: string, x = 100, y = 200): string =>
  `<g id="${id}" data-node-label="${text}"><text x="${x}" y="${y}" font-size="40" fill="#ffffff" data-node-label="${text}">${text}</text></g>`;

/** A reveal group with an ordinary text: the source declares no label for it. */
const plainGroup = (id: string, text: string, x = 300, y = 400): string =>
  `<g id="${id}"><text x="${x}" y="${y}" font-size="40" fill="#ffffff">${text}</text></g>`;

const decoration = (marker: string): string =>
  `<g id="decoration-${marker}"><path d="M10 40 C40 20 70 70 100 40" fill="none" stroke="#123456"/></g>`;

const embedOf = (source_ref: string, raw: string, reveal_group_ids: string[]): ExplainerSvgGroup => ({
  kind: "svg_group",
  svg: raw,
  view_box: "0 0 1920 1080",
  source_ref,
  backend: "archify",
  backend_version: "2.17",
  source_sha256: sha(`source:${source_ref}`),
  output_sha256: sha(raw),
  license: "MIT",
  reveal_group_ids,
});

/** The semantic role layer the chart accent may target in a chain scene. */
export const SCENARIO_ROLE_LAYER_ID = "argument-label";
/** The layer that carries the diagram. */
export const SCENARIO_ART_LAYER_ID = "art";

export interface BindingScenario {
  /** The name of the scenario, as it is written in the evidence. */
  readonly name: string;
  /** The scene under test. */
  readonly scene: ExplainerScene;
  /** The board the scene belongs to. */
  readonly board: Storyboard;
  /** The embeds of the scene, in the order the layers carry them. */
  readonly embeds: readonly ExplainerSvgGroup[];
  /** The text the scene authors in its role layer. */
  readonly authored: ExplainerText;
  /** The group of the embed the authored label is read from. */
  readonly authored_group_id: string;
  /** The source the authored label is read from. */
  readonly authored_source_ref: string;
}

interface ScenarioInput {
  readonly name: string;
  /** The raw SVG of every embed, with the source id it is carried under. */
  readonly embeds: readonly { readonly source_ref: string; readonly raw: string; readonly groups: readonly string[] }[];
  /** Which embed the scene authors its label from. */
  readonly authored_embed: number;
  /** The group of that embed that declares the label. */
  readonly authored_group_id: string;
}

function build(input: ScenarioInput): BindingScenario {
  const embeds = input.embeds.map((entry) => embedOf(entry.source_ref, entry.raw, [...entry.groups]));
  const sources = embeds.map((embed) => ({
    source_id: embed.source_ref,
    sha256: embed.source_sha256,
    kind: "analysis_framework" as const,
    label: `the diagram of ${embed.source_ref}`,
  }));
  const claims = embeds.map((embed) => ({
    claim_id: `claim-${embed.source_ref}`,
    kind: "analysis" as const,
    source_ids: [embed.source_ref],
  }));
  const authoredEmbed = embeds[input.authored_embed]!;
  const authoredClaim = claims[input.authored_embed]!;
  // The authored text is the source's own label, read through the production adapter — the same
  // thing the production authoring entry authors.
  const adapted = adaptExplainerSource(authoredEmbed, "scenario-label");
  const label = adapted.labels.find((entry) => entry.group_id === input.authored_group_id);
  // A source that declares no label for that group is the plain-text scenario: the scene then
  // authors its own text of that wording, at its own place, and the source's ordinary text is
  // a different element that has to survive.
  const authored: ExplainerText = label?.primitive ?? {
    kind: "text",
    x: 60000,
    y: 60000,
    font_size: 4000,
    text: SCENARIO_WORDING,
    fill: "#ffffff",
    anchor: "start",
  };
  const layers = [
    {
      layer_id: SCENARIO_ART_LAYER_ID,
      claim_ids: claims.map((claim) => claim.claim_id),
      primitives: [...embeds],
    },
    {
      layer_id: SCENARIO_ROLE_LAYER_ID,
      claim_ids: [authoredClaim.claim_id],
      primitives: [authored],
    },
  ];
  const reveal_steps = [
    { start_frame: 0, end_frame: 240, layer_id: SCENARIO_ART_LAYER_ID, action: "show" as const },
    ...embeds.flatMap((embed) =>
      embed.reveal_group_ids.map((group, index) => ({
        start_frame: 10 + index * 10,
        end_frame: 60 + index * 10,
        layer_id: SCENARIO_ART_LAYER_ID,
        group_id: group,
        action: "show" as const,
      })),
    ),
    { start_frame: 30, end_frame: 120, layer_id: SCENARIO_ROLE_LAYER_ID, action: "show" as const },
    { start_frame: 60, end_frame: 200, layer_id: SCENARIO_ROLE_LAYER_ID, action: "highlight" as const },
  ];
  const scene: ExplainerScene = {
    scene_id: "scene-scenario",
    shot_id: "s1",
    paragraph_id: "p1",
    duration_frames: 240,
    fps: 30,
    design_width: 1920,
    design_height: 1080,
    recipe: "conditional_chain_v1",
    coordinate_unit: "centipixel",
    sources,
    claims,
    layers,
    reveal_steps,
  };
  const board: Storyboard = {
    kind: "storyboard",
    fps: 30,
    shots: [{ shot_id: "s1", paragraph_id: "p1", asset_id: null, duration_frames: 240, caption: "", concept_text: "" }],
    explainer_scenes: [scene],
  };
  return {
    name: input.name,
    scene,
    board,
    embeds,
    authored,
    authored_group_id: input.authored_group_id,
    authored_source_ref: authoredEmbed.source_ref,
  };
}

/** Two embeds, each with its own marked label of the very same wording. */
export function sameWordingInTwoEmbeds(): BindingScenario {
  return build({
    name: "same-wording-in-two-embeds",
    embeds: [
      {
        source_ref: "source-one",
        raw: root(markedGroup("node-one", SCENARIO_WORDING) + decoration("one")),
        groups: ["node-one"],
      },
      {
        source_ref: "source-two",
        raw: root(markedGroup("node-two", SCENARIO_WORDING) + decoration("two")),
        groups: ["node-two"],
      },
    ],
    authored_embed: 0,
    authored_group_id: "node-one",
  });
}

/** One embed whose only text of that wording is an ordinary text, not a declared label. */
export function plainSameWordingInOneEmbed(): BindingScenario {
  return build({
    name: "plain-same-wording-in-one-embed",
    embeds: [
      {
        source_ref: "source-one",
        raw: root(plainGroup("node-one", SCENARIO_WORDING) + decoration("one")),
        groups: ["node-one"],
      },
    ],
    authored_embed: 0,
    authored_group_id: "node-one",
  });
}

/** One embed with a marked label and an ordinary text of the very same wording. */
export function markedAndPlainSameWording(): BindingScenario {
  return build({
    name: "marked-and-plain-same-wording",
    embeds: [
      {
        source_ref: "source-one",
        raw: root(markedGroup("node-one", SCENARIO_WORDING) + plainGroup("node-two", SCENARIO_WORDING) + decoration("one")),
        groups: ["node-one", "node-two"],
      },
    ],
    authored_embed: 0,
    authored_group_id: "node-one",
  });
}

/** Every scenario of this ticket, in the order the review names them. */
export function allScenarios(): BindingScenario[] {
  return [sameWordingInTwoEmbeds(), plainSameWordingInOneEmbed(), markedAndPlainSameWording()];
}
