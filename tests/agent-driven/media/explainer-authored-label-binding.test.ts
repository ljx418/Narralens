/**
 * D-02, round 4 — the omission of the source's own copy of an authored label.
 *
 * The independent review of round 3 found that the scene compiler bound the omission to a
 * *wording*: every SVG embed of the scene was told to leave out the text the scene authors, and
 * the adapter removed every text of the source that carried that wording. A wording two embeds
 * share therefore lost both copies, and an ordinary text of the same wording inside one embed
 * lost its copy as well — a text that is not the label at all.
 *
 * The fixed behaviour binds the omission to one explicitly located node of one embed: the
 * source's own marked label of one reveal group, chosen by the source the scene's own claim
 * points at. Everything else of the source — the other embed's copy of the same wording, an
 * ordinary text of the same wording, every geometry and every alpha — stays as the source wrote
 * it.
 *
 * These are the regressions the review asked for: the same wording across two embeds, and the
 * same wording as an ordinary text inside one embed.
 */
import { describe, expect, it } from "vitest";
import { checkExplainerScenes, compileExplainerScene } from "../../../src/host/render/explainer-scene-compiler.js";
import {
  SCENARIO_WORDING,
  markedAndPlainSameWording,
  plainSameWordingInOneEmbed,
  sameWordingInTwoEmbeds,
} from "../fixtures/d02-label-binding-scenes.js";

/** The visible text elements of a compiled page, in document order. */
const visibleTexts = (html: string): string[] => html.match(/<text[^>]*>[^<]*<\/text>/g) ?? [];
const withWording = (html: string): string[] => visibleTexts(html).filter((text) => text.includes(SCENARIO_WORDING));
/** The texts the source itself marks as a label. */
const markedWithWording = (html: string): string[] =>
  visibleTexts(html).filter((text) => text.includes(`data-node-label="${SCENARIO_WORDING}"`));
/** The body of one reveal group of the compiled page. */
const groupBody = (html: string, groupId: string): string => {
  const match = html.match(new RegExp(`<g[^>]*data-reveal-group="${groupId}"[^>]*>([\\s\\S]*?)</g>`));
  if (match === null) throw new Error(`the compiled page must carry the group ${groupId}`);
  return match[1]!;
};

describe("the same wording in two embeds", () => {
  const scenario = sameWordingInTwoEmbeds();

  it("leaves the copy of the embed the scene does not author alone", () => {
    const page = compileExplainerScene(scenario.scene, 1920, 1080);
    // The scene's own copy of the label, and the other embed's own copy of it.
    expect(withWording(page)).toHaveLength(2);
    // Only the embed the scene does not author keeps the source's marked element.
    expect(markedWithWording(page)).toHaveLength(1);
  });

  it("leaves out only the marked element of the embed the scene authors", () => {
    const page = compileExplainerScene(scenario.scene, 1920, 1080);
    // The group of the embed the scene authors keeps its own geometry, but not the label.
    expect(groupBody(page, "node-one")).not.toContain(SCENARIO_WORDING);
    // The other embed keeps its own copy of the label, marked as its own.
    expect(groupBody(page, "node-two")).toContain(SCENARIO_WORDING);
    expect(groupBody(page, "node-two")).toContain(`data-node-label="${SCENARIO_WORDING}"`);
  });

  it("keeps the base diagram's own bytes", () => {
    expect(() => checkExplainerScenes(scenario.board)).not.toThrow();
    for (const embed of scenario.embeds) {
      expect(embed.svg).toContain(`data-node-label="${SCENARIO_WORDING}"`);
    }
  });
});

describe("the same wording as an ordinary text inside one embed", () => {
  const scenario = plainSameWordingInOneEmbed();

  it("keeps the ordinary text: it is not the label the scene authors", () => {
    const page = compileExplainerScene(scenario.scene, 1920, 1080);
    // The scene's own copy of the wording, and the source's ordinary text of it.
    expect(withWording(page)).toHaveLength(2);
    expect(markedWithWording(page)).toHaveLength(0);
  });

  it("keeps the source's own bytes and its decoration", () => {
    expect(() => checkExplainerScenes(scenario.board)).not.toThrow();
    const page = compileExplainerScene(scenario.scene, 1920, 1080);
    expect(page).toContain('stroke="#123456"');
  });
});

describe("a marked label and an ordinary text of the same wording", () => {
  const scenario = markedAndPlainSameWording();

  it("leaves out the marked element and keeps the ordinary text", () => {
    const page = compileExplainerScene(scenario.scene, 1920, 1080);
    // The scene's own copy of the wording, and the ordinary text of it.
    expect(withWording(page)).toHaveLength(2);
    expect(markedWithWording(page)).toHaveLength(0);
    expect(groupBody(page, "node-one")).not.toContain(SCENARIO_WORDING);
    expect(groupBody(page, "node-two")).toContain(SCENARIO_WORDING);
  });

  it("refuses nothing: the source is read, not turned away", () => {
    expect(() => checkExplainerScenes(scenario.board)).not.toThrow();
    expect(() => compileExplainerScene(scenario.scene, 1920, 1080)).not.toThrow();
  });
});
