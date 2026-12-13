/**
 * The explicit semantic roles of the second diagram kind — a conditional chain.
 *
 * A chain scene may only be accented on the layer that carries the argument's own node or
 * relation label. The scene declares that layer twice: by the semantic id named here, and by
 * highlighting it in its own reveal plan. Selection is semantic only; size and opacity are
 * refusal protection, never a way to find the target.
 *
 * This module owns the vocabulary and nothing else. The chart accent reads an untrusted board
 * and keeps its own defensive readers of the reveal plan; the scene compiler reads validated
 * contract data. Both use the ids below, so the two cannot drift apart.
 */

import type { ExplainerScene } from "../../contracts/agent-driven-types.js";

/**
 * The semantic roles a chain scene may carry. A layer id outside this set is never a chain
 * accent target, whatever it contains.
 */
export const EXPLAINER_SEMANTIC_ROLE_LAYERS: ReadonlySet<string> = new Set(["argument-label", "argument-relation"]);

/**
 * The layers the scene itself declares as its emphasis: the layer-level highlight steps of its
 * own reveal plan. A highlighted group inside an embed is not an authored layer of this scene.
 */
export function declaredEmphasisLayerIds(scene: ExplainerScene): readonly string[] {
  const ids: string[] = [];
  for (const step of scene.reveal_steps ?? []) {
    if (step?.action !== "highlight" || step.group_id !== undefined) continue;
    const id = step.layer_id;
    if (typeof id === "string" && !ids.includes(id)) ids.push(id);
  }
  return ids;
}

/**
 * The semantic role layers this scene actually declares: the roles the whitelist names and
 * the scene's own reveal plan highlights.
 */
export function semanticRoleLayerIds(scene: ExplainerScene): ReadonlySet<string> {
  const declared = new Set(declaredEmphasisLayerIds(scene));
  return new Set([...declared].filter((id) => EXPLAINER_SEMANTIC_ROLE_LAYERS.has(id)));
}
