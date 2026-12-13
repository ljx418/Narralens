# DataMagic production integration: independent read-only review

Result: one P1 runtime/contract inconsistency found; correction and byte-specific re-review are required. No additional concrete arbitrary-JS, missing-runtime-file or timing-authority bypass was identified in the inspected closure. This is not full NL004 external review, human/aural acceptance, a new native MP4 pass or formal adoption.

Review scope: the 21 files in B/docs/execution/nl-004-compat/review-input-hashes.json; source/compiler/plan/Assembler/Verifier; upstream/ported component and timing source; generator/provenance/license files; production/unit test definitions and saved diagnostic/browser evidence. Both initial and final hash checks compared all 21 actual file SHA256s with the supplied manifest: 21 checked, zero mismatches. No shared source edits, tests, browser sessions, rendering, services or model tasks were started by this reviewer. Image inspection used view_image on already generated PNGs only.

W=/mnt/c/workSpace/videoWorkLine/Narralens-agents/main-integration; B=/mnt/c/workSpace/videoWorkLine/Narralens.

## P1 — legal 24-frame spacing can crash the pinned runtime

Locations: src/host/render/datamagic-ranked-recipe.ts:17-18; tools/build-datamagic-recipe.mts:26; src/host/render/recipes/datamagic/sceneTiming.ported.txt:16-17.

Minimal legal configuration: a 180-frame rankedFixture-style scene with the base layer show [0,1), row cn show [60,84), row us show [84,108). Keep all other required props/source bindings normal. Compiler accepts both 24-frame step lengths, exactly 24-frame start separation, ordered reveals and the required final hold (108+45<=180). The generator maps row frames to seconds by dividing by 30, producing 2 and 2.8. The runtime's inherited validateRows subtracts floating seconds and checks `<0.8`; IEEE 754 gives `2.8 - 2 === 0.7999999999999998`. It throws 'Reveals must be at least 0.8 seconds apart.' before normal rendering, despite plan/compiler acceptance. No invalid author data or tampering is required.

Fix the port's validation in the same integer frame domain, or use a justified tolerance at the conversion boundary. Retain immutable upstream bytes; regenerate and re-pin the port/runtime. Regression must exercise an exact nonzero 24-frame boundary through the generated runtime, not just compile-time string output. MAIN acknowledged this finding and is preserving/reproducing the old runtime before repair; that repair was not part of the 21-file candidate reviewed here.

Relevant candidate SHA256s:
- datamagic-ranked-recipe.ts aa849b1d5f4b385a5996ce1e4fdd9c47e74b861c538690e2694cb05a7e1dedef
- tools/build-datamagic-recipe.mts 5141047c561d92193c183ca0564d51244e996505db2b4aa7ea248971d8a1132b
- sceneTiming.ported.txt 37d2e59396482a0ba8a1b895b043e93a00ad4c709c359d57e4ff9900c83b298e
- runtime.generated.ts 4e030d81be5b328b88b42051ad2e5aedcc2b1d1c6657792d6956938a7cfdad8c

## Reviewed integration closure

Closed schema has no author HTML/component/JS/icon URL field. Values and scales remain canonical integers; runtime derives displayed decimals from value/value_scale. Source_ref binds scene source and a layer claim. Ranked scenes are limited to one primitive/one layer, explicit supported recipe, unique row IDs and one 24-frame show per row, preventing generic layer/SVG rendering from silently discarding ranked content.

Narrated datamagic_ranked now participates in the same plan timing_binding check as svg_group: exact registered narration SHA, actual cumulative shot start and canonical subtitle_cues digest. Existing duration/scene/reveal checks and actual cue validation remain. Row timing comes exclusively from reveal_steps and is inserted as immutable row_frames; no second author clock or Remotion renderer was introduced.

Assembler writes the controlled `scenes/datamagic-runtime.js` once when any scene needs it (native-draft-assembler.ts:110). Compiled scene pages reference the local basename, resolving to that same scenes directory. PreparedDraftVerifier rebuilds each scene byte-for-byte, requires the exact generated runtime bytes, and includes that file in its exhaustive expectedFiles set (prepared-draft-verifier.ts:232-237). Missing/extra/modified runtime files cannot be legalized merely by refreshing caller hashes/source digest. Runtime bytes also participate in the staged source graph. The fixed local JS file avoids the old inline React bundle's accidental dependency-extractor match without opening an author-supplied JS entry point. User strings remain JSON escaped at the script boundary and React renders text as text.

The source compiler and Verifier share the same runtime constant, so a future runtime edit changes expected prepared bytes. Saved page/runtime tamper tests demonstrate both routes were exercised. This reviewer did not independently rerun them or assert that an entire new native video was made.

## Source port, SVG parser and visual evidence

Generator checks original RankedReveal and sceneTiming SHA against pinned provenance, ports explicit frame/fps/duration props, removes Remotion dependency and arbitrary icon support, and emits a deterministic local bundle. Upstream MIT and React/react-dom license files are retained. Styling adaptations are explicit: local font, larger text, dark palette, subtitle safe region and hidden brand/footer. The original ranking, mark values/ratios and active-row/caption/takeaway transitions are present in the reviewed port. Locale-sensitive tie ordering remains inherited upstream behavior; no concrete failure was demonstrated in the fixed local environment.

For ztd, parser now accepts font-variant-numeric/overflow/pointer-events presentation properties and React's opaque guillemet IDs, then rewrites source IDs and all references into the existing ASCII namespace. Element/attribute, fragment-only href/URL and CSS function checks remain; unknown executable elements/events/external references are not broadly allowed. Saved pre-fix adapter rejection and post-fix actual SVG evidence remain distinct. No new parser safety bypass was identified.

Inspected existing DataMagic production frames at13.2 and20.9667 seconds show readable dark-panel title/question, ranked32/15 and later takeaway. The early isolated ztd default frame has small country/value/axis text; MAIN clarified it is historical and not the selected production presentation. The new production-frames-v2/ztd-production-25.png was independently viewed: title, country labels, chart numbers, axis and retained 4.7x/qualification/equipment-technology-industry groups are large and readable. Displayed numbers17.7/83.5 are rounded to one decimal in this chart; do not claim those pixels display the source's full17.69/83.53 precision. No overlap/crop blocker was observed in that sampled v2 frame. These are browser page PNGs, not proof of a new NativeRenderer MP4 or subtitle compositing.

## Evidence and limits

production-checks.txt records all9 worker/prepared/tamper cases passing, plus source/scene test passes. MAIN subsequently reported117 related tests, typecheck and runtime --check passed. Saved production-browser-v2-result.json records both production pages' repeated/reverse DOM+PNG agreement, no errors and no network requests, with status explicitly NATIVE_VIDEO_NOT_RUN. Those successful sample paths do not cover the exact24-frame P1 case above. Old failed diagnostics are retained rather than converted into pass evidence.

Final verdict for this frozen candidate: P1 remains open. No claims are made about corrected future hashes, exhaustive typography combinations, actual new native playback/audio, formal project registration, Run/Coordinator adoption, native ack or human approval. Recheck the manifest after the planned timing repair and verify the new runtime boundary evidence before closing P1.
