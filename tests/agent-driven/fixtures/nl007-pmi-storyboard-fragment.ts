/**
 * The NL-007 PMI storyboard fragment, as a checked-in test fixture.
 *
 * The two route tests used to read `actual-storyboard-artifact.json` out of a sibling
 * Narralens checkout. That file is not tracked by Git, so every other checkout — a fresh
 * clone, CI, a second worktree — failed on a missing path rather than on the behaviour
 * under test. This fixture carries the same real data inside the repository instead.
 *
 * It is a fragment, not the storyboard: the real PMI comparison scene, one real control
 * scene, their two shots and two real subtitle cues. Everything else of the frozen board is
 * omitted, and `provenance` pins where the fragment came from — the real artifact ref and
 * its `sha256`, the per-scene digests, and the fragment's own digest. A reader holding the
 * source artifact can recompute every one of those; a test cannot, because the source is
 * deliberately no longer read at runtime.
 */

import type { ExplainerScene, Storyboard } from "../../../src/contracts/agent-driven-types.js";
import fragment from "./nl007-pmi-storyboard-fragment.json";

export const NL007_FRAGMENT_PROVENANCE = fragment.provenance;

/** The fragment board: two real scenes, their shots and two real cues. */
export const NL007_FRAGMENT_BOARD = fragment.board as unknown as Storyboard;

export const NL007_PMI_SCENE_ID = "scene-nl007-pmi";
export const NL007_CONTROL_SCENE_ID = "scene-nl007-china-cpi";

function scene(sceneId: string): ExplainerScene {
  const found = NL007_FRAGMENT_BOARD.explainer_scenes!.find((candidate) => candidate.scene_id === sceneId);
  if (found === undefined) throw new Error(`the NL-007 fragment must carry ${sceneId}`);
  return found;
}

/** The real comparison chart scene this ticket's accent target lives in. */
export const NL007_PMI_SCENE = scene(NL007_PMI_SCENE_ID);

/** A second real scene of the same board; it must survive the accent byte for byte. */
export const NL007_CONTROL_SCENE = scene(NL007_CONTROL_SCENE_ID);
