/**
 * NL-011 · the acceptance COMPOSITION of the v2 round · the facts the driver supplies.
 *
 * Round 8 proved that a created project holds only its `brief` carrier: the driver
 * expected a Script and a Storyboard that the creation path never produces, so the real
 * created-task route had nothing to name, no task job existed, and the Host's preview
 * worker had no SOURCE_ONLY to turn into a preview job.
 *
 * These cases are about the COMPOSITION that repairs that — the material, the intake
 * that names it, the Script, the Storyboard and the registration bodies — and they are
 * written against PRODUCTION's own rules, not against a copy of them:
 *
 *   · the frozen contract validates the Script, the Storyboard and the registration;
 *   · `assertBriefConsistency` — the Host's own rule for a brief that names assets —
 *     validates the brief the round publishes;
 *   · the storyboard's shots have to cover the Script's paragraphs, because the real
 *     authority resolves the shot paragraphs through the Script the storyboard names;
 *   · the narration's frames and the storyboard's frames have to be the SAME number,
 *     because the native plan refuses a narration that does not carry the whole film.
 */
import { expect, it } from "vitest";

import { validateAgentDefinition } from "../../../src/contracts/agent-driven-validator.js";
import { validateLocalAssetDefinition } from "../../../src/contracts/agent-local-assets-validator.js";
import type { LocalAssetRegistrationRequest } from "../../../src/contracts/agent-local-assets-types.js";
import { assertBriefConsistency } from "../../../src/host/creative/creative-service.js";
import type { Script, ShortFilmBrief, Storyboard } from "../../../src/contracts/agent-driven-types.js";
import { styleDigest } from "../../../src/host/creative/digest.js";
import {
  ACCEPTANCE_SHOT_FRAMES,
  ACCEPTANCE_TOTAL_FRAMES,
  acceptanceBriefWithAssets,
  acceptanceScriptContent,
  acceptanceStoryboardContent,
  localAssetRegistrationBody,
} from "../../../docs/execution/nl-011-queue-recovery/nl011-v2-isolated-host.js";

/** The two assets the round registers, as the Host's own receipt describes them. */
const assets = [
  {
    asset_id: "asset_aaaa",
    kind: "video" as const,
    rights_ref: { id: "rights_aaaa", version: 1, sha256: "a".repeat(64) },
  },
  {
    asset_id: "asset_bbbb",
    kind: "audio" as const,
    rights_ref: { id: "rights_bbbb", version: 1, sha256: "b".repeat(64) },
  },
];

it("the Script and the Storyboard the round publishes satisfy the frozen contract", () => {
  const script = validateAgentDefinition<Script>("Script", acceptanceScriptContent());
  expect(script.kind).toBe("script");
  expect(script.paragraphs.length).toBe(3);
  const board = validateAgentDefinition<Storyboard>("Storyboard", acceptanceStoryboardContent("asset_aaaa"));
  expect(board.kind).toBe("storyboard");
  expect(board.fps).toBe(30);
  expect(board.shots.length).toBe(3);
});

it("the storyboard's shots cover the Script's paragraphs, because the authority resolves them", () => {
  const script = acceptanceScriptContent();
  const board = acceptanceStoryboardContent("asset_aaaa");
  const paragraphs = new Set(script.paragraphs.map((paragraph) => paragraph.paragraph_id));
  for (const shot of board.shots) {
    expect(paragraphs.has(shot.paragraph_id)).toBe(true);
  }
  // And every paragraph of the Script is used — a paragraph nobody shows is a paragraph
  // the Script does not really carry.
  const used = new Set(board.shots.map((shot) => shot.paragraph_id));
  expect(used.size).toBe(script.paragraphs.length);
});

it("the film's frames are the narration's frames: the plan refuses a narration that is shorter", () => {
  const board = acceptanceStoryboardContent("asset_aaaa");
  const total = board.shots.reduce((sum, shot) => sum + shot.duration_frames, 0);
  expect(total).toBe(ACCEPTANCE_TOTAL_FRAMES);
  expect(total).toBe(Object.values(ACCEPTANCE_SHOT_FRAMES).reduce((sum, frames) => sum + frames, 0));
  // The narration the round registers is three seconds of 48 kHz audio: ninety frames at
  // thirty frames a second — the very number the film carries.
  expect(ACCEPTANCE_TOTAL_FRAMES).toBe(3 * 30);
});

it("the shot without an asset carries a concept text, and every shot carries a caption", () => {
  const board = acceptanceStoryboardContent("asset_aaaa");
  for (const shot of board.shots) {
    expect(shot.caption.length).toBeGreaterThan(0);
    if (shot.asset_id === null) expect(shot.concept_text.length).toBeGreaterThan(0);
    else expect(shot.concept_text).toBe("");
  }
  // The concept text is SHORT on purpose: the native card has a fixed size and a text
  // that does not fit is refused by the assembler, not silently clipped.
  const concept = board.shots.find((shot) => shot.asset_id === null)!.concept_text;
  expect(concept.length).toBeLessThanOrEqual(64);
});

it("the brief that names the registered assets passes the Host's own consistency rule", () => {
  const style = {
    style_id: "nl011-v2-acceptance-style",
    version: 1,
    visual_direction: "the isolated v2 acceptance round",
    voice_direction: "the isolated v2 acceptance round",
    subtitle_direction: "the isolated v2 acceptance round",
    style_digest: "",
  };
  const base: ShortFilmBrief = {
    topic: "the isolated v2 acceptance sample",
    audience: "the isolated v2 acceptance round",
    duration_seconds: 79,
    tone: "explanatory",
    local_asset_ids: [],
    narration_asset_id: null,
    concept_summary: "the diagnostic acceptance brief of the v2 round",
    content_brief: {
      script_ref: null,
      material_strategy: {
        mode: "authorized_local_only",
        asset_ids: [],
        rights_refs: [],
        narration_asset_id: null,
        selection_notes: "the isolated v2 acceptance round",
      },
      style: { ...style, style_digest: styleDigest(style) },
    },
  };
  const brief = acceptanceBriefWithAssets(base, assets);
  // The Host's own rule: the strategy names exactly the assets of the brief, the
  // narration is the brief's narration, the mode is the local one, and the style digest
  // is the digest of the style.
  expect(() => assertBriefConsistency(brief)).not.toThrow();
  expect(brief.local_asset_ids).toEqual(["asset_aaaa", "asset_bbbb"]);
  expect(brief.narration_asset_id).toBe("asset_bbbb");
  expect(brief.content_brief.material_strategy.asset_ids).toEqual(["asset_aaaa", "asset_bbbb"]);
  expect(brief.content_brief.material_strategy.rights_refs.length).toBe(2);
  expect(brief.content_brief.material_strategy.narration_asset_id).toBe("asset_bbbb");
  // The style is carried over byte for byte: the run's style reference is the project's
  // `brief` carrier, and the carrier's style has to equal the SELECTED intake's style.
  expect(brief.content_brief.style).toEqual(base.content_brief.style);
  // And the brief WITHOUT the assets is the one the creation path wrote: the round does
  // not invent a brief, it updates the one the project already holds.
  expect(() => assertBriefConsistency(base)).not.toThrow();
});

it("the registration bodies satisfy the frozen local-asset contract, per kind", () => {
  const video = validateLocalAssetDefinition<LocalAssetRegistrationRequest>("RegistrationRequest", localAssetRegistrationBody({
    projectId: "project-a", candidateId: "cand_1", kind: "video",
    idempotencyKey: "nl011-v2-asset-1", correlationId: "nl011-v2-asset-video",
  }));
  expect(video.project_id).toBe("project-a");
  // A VIDEO has NO recording origin: it was not recorded by a human, and saying so would
  // be a claim the round cannot make.
  expect(video.recording_origin).toBeNull();
  expect(video.source.kind).toBe("generated");
  expect(video.license.status).toBe("cleared");
  expect(video.license.commercial_use).toBe(true);
  const audio = validateLocalAssetDefinition<LocalAssetRegistrationRequest>("RegistrationRequest", localAssetRegistrationBody({
    projectId: "project-a", candidateId: "cand_2", kind: "audio",
    idempotencyKey: "nl011-v2-asset-2", correlationId: "nl011-v2-asset-audio",
  }));
  // An AUDIO has one: it was synthesised, and saying so is honest.
  expect(audio.recording_origin).toBe("synthetic");
});

it("the idempotency key of a registration is the one the frozen contract accepts", () => {
  const body = localAssetRegistrationBody({
    projectId: "project-a", candidateId: "cand_1", kind: "video",
    idempotencyKey: "nl011-v2-asset-abcdef0123456789", correlationId: "nl011-v2-asset-video",
  });
  expect(body.meta.idempotency_key).toMatch(/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/);
  expect(body.meta.correlation_id.length).toBeGreaterThan(0);
});
