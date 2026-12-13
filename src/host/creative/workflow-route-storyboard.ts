/**
 * NL-008 图解重点色 (chart accent) — the one controlled template parameter of the first round.
 *
 * The accent is a closed server-side enum mapped to a fixed hex value, applied to the `fill`
 * of already-authored rect/text primitives inside an existing scene. Nothing else about the
 * board moves: labels, subtitle cues, background, layout, animation timing, sources, claims
 * and every non-target primitive stay field-for-field identical, and the input is never
 * touched. This module performs no I/O, no scheduling, no registration and no rendering; the
 * visible change is produced later by the existing `NativeDraftAssembler →
 * compileExplainerScene → NativeRenderer` chain.
 *
 * Two diagram kinds carry authored fills the parameter can reach:
 *   - `comparison_v1` — the first kind. Its charts are authored layer by layer, so a bar and
 *     the label that reads it are both reachable.
 *   - `conditional_chain_v1` — the second kind. The parameter is defined for one explicit
 *     semantic layer: the layer that carries the argument's own node or relation label. The
 *     scene declares that layer twice — by the semantic id the whitelist below names, and by
 *     highlighting it in its own reveal plan. Selection is semantic only: size and opacity
 *     are refusal protection, never a way to find the target. A chain scene that keeps its
 *     nodes inside a source-owned embed therefore has no accent target at all, and says so.
 *
 * The comparison path is frozen. A published route re-derives its storyboard digest through
 * this module, so narrowing or widening the comparison path would invalidate sealed routes.
 * Its scope, its refusal order, its reason codes and its refusal wording stay exactly as
 * they were.
 *
 * Refusal order is fixed so one input always yields one stable reason:
 *   1. the accent enum, 2. the target record shape, 3. the index list,
 *   4. the board shape, 5. the unique scene, 6. the scene recipe,
 *   7. the unique layer, 8. the semantic layer (a chain scene only),
 *   9. each targeted primitive, 10. the deep plain-data copy,
 *   11. the fill replacement on that copy.
 */

import type { ExplainerScene, Storyboard } from "../../contracts/agent-driven-types.js";
import type { WorkflowChartAccentTarget } from "../../contracts/workflow-route-contract.js";
import { ProductError } from "./trusted-context.js";
import { EXPLAINER_SEMANTIC_ROLE_LAYERS } from "./explainer-semantic-roles.js";

/** The closed accent vocabulary. There is no free-form colour and no client-supplied hex. */
export const WORKFLOW_CHART_ACCENT_FILLS = {
  amber: "#f4c778",
  teal: "#6cd9ad",
} as const;

export type WorkflowChartAccent = keyof typeof WORKFLOW_CHART_ACCENT_FILLS;

/** The accent target is a contract DTO: the App names it and the Host applies it, so the
 * shape is owned by the contract layer and only re-exported here. */
export type { WorkflowChartAccentTarget };

const TARGET_FIELDS = ["scene_id", "layer_id", "primitive_indices"] as const;
const ACCENTABLE_KINDS = new Set(["rect", "text"]);
/** Only the comparison chart scene exposes deterministic rect/text fills to this parameter. */
const ACCENTABLE_RECIPE = "comparison_v1";
/** The second diagram kind: a conditional chain. */
const CHAIN_RECIPE = "conditional_chain_v1";
/**
 * The explicit semantic whitelist of the chain kind. A chain scene may only be accented on the
 * layer that carries the argument's own node or relation label; the scene declares that layer
 * by naming it one of these roles and by highlighting it in its reveal plan. Nothing else in
 * a chain scene is a target — not the question, not a node plate, not a connector.
 */
const CHAIN_ACCENT_SEMANTIC_LAYERS = EXPLAINER_SEMANTIC_ROLE_LAYERS;
/** The design canvas in centipixel — the same fixed canvas the scene compiler checks against. */
const CANVAS_WIDTH = 192000;
const CANVAS_HEIGHT = 108000;
/**
 * A scene backdrop covers at least this much of the canvas in both directions. The real
 * conditional chain scene carries exactly such a panel — `readability-panel`, 178000×72000
 * of a 192000×108000 canvas — and recolouring it would repaint the whole scene rather than
 * accent one authored element of it.
 */
const BACKDROP_WIDTH_RATIO = 0.5;
const BACKDROP_HEIGHT_RATIO = 0.5;

function refuse(reason: string, message: string, details: Record<string, unknown> = {}): never {
  throw new ProductError("INVALID_REQUEST", message, { details: { reason, ...details } });
}

/** Reads an own property without ever invoking an accessor. */
function ownData(holder: object, key: string, at: string): unknown {
  const descriptor = Object.getOwnPropertyDescriptor(holder, key);
  if (descriptor === undefined || !("value" in descriptor)) {
    refuse("board_not_plain_data", "The storyboard must be plain data", { at, field: key });
  }
  return descriptor.value;
}

function readRecord(value: unknown, reason: string, message: string, details: Record<string, unknown>): object {
  if (typeof value !== "object" || value === null || Array.isArray(value)) refuse(reason, message, details);
  return value;
}

function readAccent(accent: unknown): string {
  if (typeof accent !== "string" || !Object.hasOwn(WORKFLOW_CHART_ACCENT_FILLS, accent)) {
    refuse("accent_not_supported", "The chart accent must be amber or teal", { accent: typeof accent === "string" ? accent : null });
  }
  return WORKFLOW_CHART_ACCENT_FILLS[accent as WorkflowChartAccent];
}

function readTarget(target: unknown): { scene_id: string; layer_id: string; primitive_indices: readonly number[] } {
  const record = readRecord(target, "target_invalid", "The accent target must be a record", {});
  const names = Object.getOwnPropertyNames(record);
  const unexpected = names.filter((name) => !TARGET_FIELDS.includes(name as (typeof TARGET_FIELDS)[number]));
  const missing = TARGET_FIELDS.filter((field) => !names.includes(field));
  if (unexpected.length > 0 || missing.length > 0 || Object.getOwnPropertySymbols(record).length > 0) {
    refuse("target_invalid", "The accent target must hold exactly scene_id, layer_id and primitive_indices", {
      missing,
      unexpected,
    });
  }
  const sceneId = ownData(record, "scene_id", "target");
  const layerId = ownData(record, "layer_id", "target");
  const indices = ownData(record, "primitive_indices", "target");
  if (typeof sceneId !== "string" || sceneId.length === 0) {
    refuse("target_invalid", "The accent target scene_id must be a non-empty string", { scene_id: sceneId });
  }
  if (typeof layerId !== "string" || layerId.length === 0) {
    refuse("target_invalid", "The accent target layer_id must be a non-empty string", { layer_id: layerId });
  }
  if (!Array.isArray(indices)) {
    refuse("target_invalid", "The accent target primitive_indices must be an array", {});
  }
  if (indices.length === 0) {
    refuse("primitive_indices_empty", "The accent target must name at least one primitive", {});
  }
  const seen = new Set<number>();
  const read: number[] = [];
  for (let index = 0; index < indices.length; index += 1) {
    const descriptor = Object.getOwnPropertyDescriptor(indices, String(index));
    const entry: unknown = descriptor && "value" in descriptor ? descriptor.value : undefined;
    if (typeof entry !== "number" || !Number.isSafeInteger(entry)) {
      refuse("primitive_index_invalid", "The accent target primitive_indices must be safe integers", {
        entry_index: index,
        entry: typeof entry === "number" ? entry : null,
      });
    }
    if (seen.has(entry)) {
      refuse("primitive_index_duplicate", "The accent target primitive_indices must not repeat", { entry });
    }
    seen.add(entry);
    read.push(entry);
  }
  return { scene_id: sceneId, layer_id: layerId, primitive_indices: read };
}

function readScenes(board: unknown): readonly ExplainerScene[] {
  const record = readRecord(board, "board_invalid", "The storyboard must be a record", {});
  // An absent field is a board without scenes, which is its own diagnosis; only a getter is
  // non-plain data.
  const descriptor = Object.getOwnPropertyDescriptor(record, "explainer_scenes");
  if (descriptor !== undefined && !("value" in descriptor)) {
    refuse("board_not_plain_data", "The storyboard must be plain data", {
      at: "storyboard",
      field: "explainer_scenes",
    });
  }
  const scenes = descriptor?.value;
  if (!Array.isArray(scenes)) {
    refuse("board_scenes_missing", "The storyboard carries no explainer scenes", {});
  }
  return scenes as readonly ExplainerScene[];
}

function resolveScene(scenes: readonly ExplainerScene[], sceneId: string): number {
  const matches: number[] = [];
  for (let index = 0; index < scenes.length; index += 1) {
    const scene = scenes[index];
    if (typeof scene === "object" && scene !== null && ownData(scene, "scene_id", `scene[${index}]`) === sceneId) {
      matches.push(index);
    }
  }
  if (matches.length === 0) refuse("scene_not_found", "The accent target scene does not exist", { scene_id: sceneId });
  if (matches.length > 1) refuse("scene_ambiguous", "The accent target scene id is not unique", { scene_id: sceneId, matches });
  return matches[0]!;
}

function resolveLayer(scene: ExplainerScene, sceneIndex: number, layerId: string): number {
  const layers = ownData(scene, "layers", `scene[${sceneIndex}]`);
  if (!Array.isArray(layers)) refuse("board_not_plain_data", "The storyboard must be plain data", { at: `scene[${sceneIndex}]`, field: "layers" });
  const matches: number[] = [];
  for (let index = 0; index < layers.length; index += 1) {
    const layer = layers[index];
    if (typeof layer === "object" && layer !== null && ownData(layer, "layer_id", `scene[${sceneIndex}].layers[${index}]`) === layerId) {
      matches.push(index);
    }
  }
  if (matches.length === 0) refuse("layer_not_found", "The accent target layer does not exist", { scene_id: sceneIdOf(scene), layer_id: layerId });
  if (matches.length > 1) refuse("layer_ambiguous", "The accent target layer id is not unique", { layer_id: layerId, matches });
  return matches[0]!;
}

function sceneIdOf(scene: ExplainerScene): string {
  const id = ownData(scene, "scene_id", "scene");
  return typeof id === "string" ? id : "";
}

/** A recipe scene compiles through its own branch, where no authored rect/text fill is emitted. */
function assertComparisonScene(scene: ExplainerScene, sceneIndex: number): void {
  const recipe = ownData(scene, "recipe", `scene[${sceneIndex}]`);
  if (recipe !== ACCENTABLE_RECIPE) {
    refuse("scene_recipe_not_supported", "The chart accent applies to comparison scenes only", {
      scene_id: sceneIdOf(scene),
      recipe: typeof recipe === "string" ? recipe : null,
    });
  }
  assertNoRecipePrimitive(scene, sceneIndex, "The chart accent applies to comparison scenes only");
}

/**
 * A conditional chain may only be accented on the semantic layer below. A scene that compiles
 * through the recipe branch has no authored fill at all.
 */
function assertChainScene(scene: ExplainerScene, sceneIndex: number): void {
  assertNoRecipePrimitive(
    scene,
    sceneIndex,
    "The chart accent does not apply to a conditional chain scene that compiles through a recipe branch",
  );
}

/** A recipe primitive renders through its own compiler branch, so no authored fill survives. */
function assertNoRecipePrimitive(scene: ExplainerScene, sceneIndex: number, message: string): void {
  const layers = ownData(scene, "layers", `scene[${sceneIndex}]`);
  if (!Array.isArray(layers)) {
    refuse("board_not_plain_data", "The storyboard must be plain data", { at: `scene[${sceneIndex}]`, field: "layers" });
  }
  for (const [layerIndex, layer] of layers.entries()) {
    const primitives = layer?.primitives;
    if (!Array.isArray(primitives)) continue;
    for (const primitive of primitives) {
      if (primitive?.kind === "datamagic_ranked") {
        refuse("scene_recipe_not_supported", message, {
          scene_id: sceneIdOf(scene),
          layer_index: layerIndex,
        });
      }
    }
  }
}

/** Reads an own property without ever invoking an accessor; an absent property reads as absent. */
function ownOptional(holder: object, key: string): unknown {
  const descriptor = Object.getOwnPropertyDescriptor(holder, key);
  if (descriptor === undefined) return undefined;
  if (!("value" in descriptor)) {
    refuse("board_not_plain_data", "The storyboard must be plain data", { field: key });
  }
  return descriptor.value;
}

/**
 * The layers the scene itself declares as the argument's focus, read from its reveal plan.
 * A highlighted group inside an embed is not an authored layer of this scene, so it is not
 * one of these.
 */
function declaredEmphasisLayers(scene: ExplainerScene, sceneIndex: number): readonly string[] {
  const steps = ownData(scene, "reveal_steps", `scene[${sceneIndex}]`);
  if (!Array.isArray(steps)) {
    refuse("board_not_plain_data", "The storyboard must be plain data", {
      at: `scene[${sceneIndex}]`,
      field: "reveal_steps",
    });
  }
  const layers: string[] = [];
  for (const step of steps) {
    if (typeof step !== "object" || step === null || Array.isArray(step)) continue;
    if (ownOptional(step, "action") !== "highlight") continue;
    if (ownOptional(step, "group_id") !== undefined) continue;
    const layerId = ownOptional(step, "layer_id");
    if (typeof layerId === "string" && !layers.includes(layerId)) layers.push(layerId);
  }
  return layers;
}

/**
 * A chain scene may only be accented on the layer it declares as the argument's own node or
 * relation label. The semantic whitelist names the role; the scene's reveal plan names the
 * layer. Size and opacity only protect a scene from a wrong target; they never choose one.
 */
function assertChainAccentLayer(scene: ExplainerScene, sceneIndex: number, layerId: string): void {
  if (!CHAIN_ACCENT_SEMANTIC_LAYERS.has(layerId)) {
    refuse(
      "layer_not_accent_semantic",
      "The chart accent applies to the argument label layer of a conditional chain scene",
      {
        scene_id: sceneIdOf(scene),
        layer_id: layerId,
        semantic_layers: [...CHAIN_ACCENT_SEMANTIC_LAYERS],
      },
    );
  }
  const declared = declaredEmphasisLayers(scene, sceneIndex);
  if (!declared.includes(layerId)) {
    refuse(
      "layer_not_declared_emphasis",
      "The chart accent applies to the layer the conditional chain scene highlights",
      {
        scene_id: sceneIdOf(scene),
        layer_id: layerId,
        declared_emphasis_layers: [...declared],
      },
    );
  }
}

function assertTargetPrimitives(
  layer: unknown,
  sceneIndex: number,
  layerIndex: number,
  indices: readonly number[],
  sceneId: string,
  layerId: string,
  chain: boolean,
): void {
  const primitives = ownData(layer as object, "primitives", `scene[${sceneIndex}].layers[${layerIndex}]`);
  if (!Array.isArray(primitives)) {
    refuse("board_not_plain_data", "The storyboard must be plain data", {
      at: `scene[${sceneIndex}].layers[${layerIndex}]`,
      field: "primitives",
    });
  }
  for (const entry of indices) {
    if (entry < 0 || entry >= primitives.length) {
      refuse("primitive_index_out_of_range", "The accent target primitive index does not exist", {
        scene_id: sceneId,
        layer_id: layerId,
        entry,
        primitive_count: primitives.length,
      });
    }
    const primitive = primitives[entry];
    const kind = typeof primitive === "object" && primitive !== null ? ownData(primitive, "kind", `primitive[${entry}]`) : undefined;
    if (typeof kind !== "string" || !ACCENTABLE_KINDS.has(kind)) {
      refuse("primitive_kind_not_supported", "The chart accent applies to rect and text primitives only", {
        scene_id: sceneId,
        layer_id: layerId,
        entry,
        kind: typeof kind === "string" ? kind : null,
      });
    }
    const fill = ownData(primitive as object, "fill", `primitive[${entry}]`);
    if (typeof fill !== "string") {
      refuse("primitive_fill_missing", "The accent target primitive has no fill", {
        scene_id: sceneId,
        layer_id: layerId,
        entry,
      });
    }
    if (chain && kind === "rect") {
      assertNotSceneBackdrop(primitive as object, sceneId, layerId, entry);
    }
  }
}

/**
 * An opaque panel behind the diagram is a background, not an accent target: recolouring it
 * repaints the scene instead of marking one authored element of it. The comparison path is
 * frozen, so this refusal belongs to the chain path only.
 */
function assertNotSceneBackdrop(primitive: object, sceneId: string, layerId: string, entry: number): void {
  const width = ownData(primitive, "width", `primitive[${entry}]`);
  const height = ownData(primitive, "height", `primitive[${entry}]`);
  if (typeof width !== "number" || typeof height !== "number" || !Number.isFinite(width) || !Number.isFinite(height)) {
    refuse("primitive_geometry_invalid", "The accent target rect has no usable geometry", {
      scene_id: sceneId,
      layer_id: layerId,
      entry,
    });
  }
  if (width >= CANVAS_WIDTH * BACKDROP_WIDTH_RATIO && height >= CANVAS_HEIGHT * BACKDROP_HEIGHT_RATIO) {
    refuse("primitive_is_opaque_backdrop", "The chart accent does not recolour an opaque scene backdrop", {
      scene_id: sceneId,
      layer_id: layerId,
      entry,
      width,
      height,
    });
  }
}

/** Deep copy of JSON-shaped data. Accessors, symbols and exotic prototypes are refused rather
 * than silently invoked or silently dropped, so the copy is exact and side-effect free. */
function cloneData(value: unknown, path: string): unknown {
  if (value === null || typeof value !== "object") {
    if (typeof value === "function" || typeof value === "symbol") {
      refuse("board_not_plain_data", "The storyboard must be plain data", { at: path });
    }
    return value;
  }
  if (Array.isArray(value)) {
    if (Object.getOwnPropertySymbols(value).length > 0) refuse("board_not_plain_data", "The storyboard must be plain data", { at: path });
    const copy: unknown[] = new Array(value.length);
    for (const key of Object.keys(value)) {
      const descriptor = Object.getOwnPropertyDescriptor(value, key);
      if (descriptor === undefined || !("value" in descriptor)) {
        refuse("board_not_plain_data", "The storyboard must be plain data", { at: `${path}/${key}` });
      }
      (copy as unknown as Record<string, unknown>)[key] = cloneData(descriptor.value, `${path}/${key}`);
    }
    return copy;
  }
  const prototype = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) {
    refuse("board_not_plain_data", "The storyboard must be plain data", { at: path });
  }
  if (Object.getOwnPropertySymbols(value).length > 0) refuse("board_not_plain_data", "The storyboard must be plain data", { at: path });
  const copy: Record<string, unknown> = prototype === null ? Object.create(null) : {};
  for (const key of Object.keys(value)) {
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (descriptor === undefined || !("value" in descriptor)) {
      refuse("board_not_plain_data", "The storyboard must be plain data", { at: `${path}/${key}` });
    }
    copy[key] = cloneData(descriptor.value, `${path}/${key}`);
  }
  return copy;
}

/**
 * Applies the closed chart accent to the fill of existing rect/text primitives.
 *
 * @param board an existing storyboard; never mutated
 * @param target the unique scene, the unique layer and the non-empty, repeat-free safe integer
 * primitive indices inside that layer
 * @param accent the closed server-side accent name
 * @returns an independent storyboard whose only difference is the targeted fills
 * @throws ProductError INVALID_REQUEST for every unknown, unmatched, ambiguous, SVG/recipe or
 * otherwise unapproved argument; on a conditional chain scene the target must be the semantic
 * argument label layer the scene itself declares and highlights, and an opaque scene backdrop
 * is refused as well, because it is a background rather than an authored element
 */
export function applyWorkflowChartAccent(
  board: Storyboard,
  target: WorkflowChartAccentTarget,
  accent: WorkflowChartAccent,
): Storyboard {
  const fill = readAccent(accent);
  const read = readTarget(target);
  const scenes = readScenes(board);

  const sceneIndex = resolveScene(scenes, read.scene_id);
  const scene = scenes[sceneIndex]!;
  // The chain kind gets its own gate; every other recipe is still the comparison gate.
  const chain = ownData(scene, "recipe", `scene[${sceneIndex}]`) === CHAIN_RECIPE;
  if (chain) {
    assertChainScene(scene, sceneIndex);
  } else {
    assertComparisonScene(scene, sceneIndex);
  }
  const layerIndex = resolveLayer(scene, sceneIndex, read.layer_id);
  const layer = (ownData(scene, "layers", `scene[${sceneIndex}]`) as readonly unknown[])[layerIndex]!;
  if (chain) assertChainAccentLayer(scene, sceneIndex, read.layer_id);
  assertTargetPrimitives(layer, sceneIndex, layerIndex, read.primitive_indices, read.scene_id, read.layer_id, chain);

  const next = cloneData(board, "storyboard") as Storyboard;
  // The copy has the same length and order as the source, so the resolved indices still address
  // the same primitives; only their `fill` is rewritten.
  const nextPrimitives = next.explainer_scenes![sceneIndex]!.layers[layerIndex]!.primitives as unknown as Record<
    string,
    { fill: string }
  >;
  for (const entry of read.primitive_indices) {
    nextPrimitives[entry]!.fill = fill;
  }
  return next;
}
