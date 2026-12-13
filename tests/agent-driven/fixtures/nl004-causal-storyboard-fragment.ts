/**
 * The NL-004 conditional-chain storyboard fragment, as a checked-in test fixture.
 *
 * The source is a real Host run's `draft-plan.json` under
 * `var/v1-personal/host-deliveries/quarantine/cancelled-1/project/`. That file is runtime
 * state and is not tracked by Git, so every other checkout — a fresh clone, CI, a second
 * worktree — would fail on a missing path rather than on the behaviour under test. This
 * fixture carries the same real storyboard inside the repository instead: two comparison
 * scenes, one conditional chain scene, one hand-drawn logistics scene, their shots and
 * their cues.
 *
 * The conditional chain scene is the only `conditional_chain_v1` scene that exists in this
 * workspace, which makes it the real evidence for the second diagram kind: its authored
 * `question` text, its opaque `readability-panel` backdrop and its source-owned `art`
 * embed are all real, produced bytes.
 *
 * `provenance` pins where the fragment came from — the real artifact and its `sha256`, the
 * per-scene digests, and the fragment's own digest. A reader holding the source artifact
 * can recompute every one of those; a test cannot, because the source is deliberately no
 * longer read at runtime.
 */

import type { ExplainerScene, Storyboard } from "../../../src/contracts/agent-driven-types.js";
import fragment from "./nl004-causal-storyboard-fragment.json";

export const NL004_FRAGMENT_PROVENANCE = fragment.provenance;

/** The fragment board: four real scenes, their shots and their cues. */
export const NL004_FRAGMENT_BOARD = fragment.board as unknown as Storyboard;

/** The real conditional chain scene — the second diagram kind. */
export const NL004_CHAIN_SCENE_ID = "scene-nl004-p04-causal";
/** A real comparison scene whose chart is a recipe primitive (its own compiler branch). */
export const NL004_RECIPE_SCENE_ID = "scene-nl004-p02";
/** A real comparison scene whose chart is a source-owned embed. */
export const NL004_EMBED_SCENE_ID = "scene-nl004-p03";
/** A real hand-drawn logistics scene — the third diagram kind, still out of scope. */
export const NL004_LOGISTICS_SCENE_ID = "scene-nl004-p04-concept";

function scene(sceneId: string): ExplainerScene {
  const found = NL004_FRAGMENT_BOARD.explainer_scenes!.find((candidate) => candidate.scene_id === sceneId);
  if (found === undefined) throw new Error(`the NL-004 fragment must carry ${sceneId}`);
  return found;
}

/** The real conditional chain scene this ticket's accent target lives in. */
export const NL004_CHAIN_SCENE = scene(NL004_CHAIN_SCENE_ID);
/** The real comparison scene that compiles through the recipe branch. */
export const NL004_RECIPE_SCENE = scene(NL004_RECIPE_SCENE_ID);
/** The real comparison scene whose whole body is a source-owned embed. */
export const NL004_EMBED_SCENE = scene(NL004_EMBED_SCENE_ID);
/** The real hand-drawn logistics scene. */
export const NL004_LOGISTICS_SCENE = scene(NL004_LOGISTICS_SCENE_ID);
