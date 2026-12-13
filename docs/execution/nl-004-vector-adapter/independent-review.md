# NL004 SVG increment: independent read-only re-review

Review result: all three concrete findings from this review are structurally resolved in the exact bytes below. No remaining blocking finding was identified within this read-only scope. This is not approval of all NL004, native visual output, Host adoption, or human acceptance.

Reviewer performed source/test-definition reads and SHA256 capture only. No code or repository writes, tests, browser, models, or heavy tasks were run by this reviewer. MAIN reports prepared-worker 6/6 and contract plus old/new unit 71/71 passed, with type closure passed; those are MAIN's validation evidence, not independently rerun results. At the latest narrow re-review, MAIN reported final 65-unit validation and affected type checking in progress after adding the official Excalidraw fixture. These results were not independently rerun.

W=/mnt/c/workspace/videoworkline/Narralens-agents/main-integration.

SHA256 at re-review:
- src/host/render/explainer-source-adapter.ts: f2f84db2e3971489a12a34cca44f98111401933ebdbf10883c4eb1c966b5259c
- src/host/render/explainer-scene-compiler.ts: dd629536ca08ddbe8a28ba32dc4d2201f94f7567d57b48e73a1448160b023ec3
- tests/agent-driven/media/explainer-source-adapter.test.ts: d0515476dfeb7db193b316866aa06ee5856f3b6d12d1d985a42238496e847412
- tests/agent-driven/media/fixtures/explainer-upstream/excalidraw-0.18.1.svg: 695575bede923f2966f45c6eeae6bebd5e6d96cf5fd23258de02d5993c698271
- contracts/agent-driven-a.schema.json: ce377f2ca6a8d880d0d95bee188c28943896315554394f9e73ba9ba167b32e66
- src/contracts/agent-driven-types.ts: e125a2d987c56db3a36360d83b21b97eb6d5d329039ccf166b522c5c0af71a49
- src/host/agent-driven/prepared-draft-verifier.ts: cc8c04fc3e46d1b5d8bb105f2b852f6cafc6e6a02a994324272b3a4ffb665e64
- tests/agent-driven/integration/contract-freeze.test.ts: 9cd4cd898fe13825b20b4dee21fd5d683e0f0fdccdda7ad784455f29e78e504a
- tests/agent-driven/integration/explainer-prepared.test.ts: 9027823f37da79f44a91688bc5ca0bf41087fca1a1409ed9d07d988994371375

## Resolved findings

1. Early P1 ID domain collision: generated wrapper and rewritten source IDs now contain a dot (`namespace.scope`, `namespace.nN`), which the legal layer_id alphabet excludes. Namespaces themselves have a closed alphabet and unique layer/primitive inputs. CSS scope and ID selectors escape the dot; fragment href/URL values retain literal dots, which is correct for ID references. Sources cannot supply an ID that survives into another source's namespace. The regression explicitly includes the previous crafted legal layer IDs and checks final DOM ID uniqueness. It checks serialized CSS rather than real browser computed style, so visual proof remains MAIN's responsibility.

2. Early P2 parent highlight: the compiler now exempts both `target.contains(focus)` and `focus.contains(target)`. Thus focused parent subtrees remain at their computed reveal opacity and focused children retain their ancestor opacity. The added test compares nested child style before/during the completed parent's highlight. The fix does not introduce retained frame state: each frame resets geometry and opacity before applying active highlighting.

## Resolved additional P2: use/draw explicitly rejected

Previously, a local use instance inside a draw target silently faded in because the draw traversal did not reach the referenced defs geometry. This is now resolved by an explicit supported-combination boundary rather than by claiming per-instance drawing.

Adapter lines 125-127 derive containsUse and useRevealGroups from the parsed, validated tree. Group traversal is recursive, so a use nested beneath a reveal group marks that group and its selected ancestors. checkReveals (approximately lines 49-58) marks layers with any use, and reveal groups containing use, as unsupported draw targets and rejects their draw steps. This validation runs in both direct compilation and scene checks. show retains original local href/definition geometry, and no shared defs are mutated. Direct shape draw groups elsewhere remain allowed.

The added regression covers group draw rejection, show preservation, and layer draw rejection. This reviewer read the test without executing it. The implementation safely handles this limitation without adding renderer execution or a second source authority. Local use with show remains supported; per-instance stroke drawing of use is not implemented or claimed.

## Official Excalidraw static mask increment

Narrow re-review read the added Excalidraw 0.18.1 fixture and adapter allowlist changes. metadata and mask are now static XML elements; maskUnits/maskContentUnits join geometry attributes, and mask/mask-type join CSS/presentation properties. This does not bypass the existing per-element/attribute checks, local-fragment URL validation, source ID namespacing, external URL rejection, script/event rejection or CSS AST/function restrictions. No new concrete safety or authority blocker was identified in this delta.

The fixture contains empty metadata and six empty mask elements. Its added direct test compares actual path count and checks a cubic path fragment, rotation and round caps. This supports faithful preservation of those serialized elements and geometry; it does not prove a nonempty mask's actual compositing or visual output. In particular, nonempty masks with animated draw targets still need real browser validation before making broader mask-fidelity claims. No browser or native renderer was run by this reviewer, and the reported official export execution itself was performed by MAIN, not observed or reproduced in this review.

## Reviewed boundaries

No additional concrete script/external-reference or source-authority bypass was identified in the inspected scope. XML element/attribute namespace checks, URL fragment resolution, CSS AST checks, and source-output hashing remain fail closed on the covered unsupported features. Storyboard preserves source bytes; compiler source hash binding, sidecar generation, task input_refs digest matching, and PreparedDraftVerifier deterministic page/sidecar reconstruction remain aligned.

The actual Plot worker test exercises prepared creation and independent Verifier reproving, and checks inherited author bytes/commit preservation. It does not itself render the SVG in Chromium or prove pixel/typography correctness. Schema snapshot test limits the increment to ExplainerLayer/ExplainerReveal/ExplainerSvgGroup and retains old contract vector execution; this reviewer did not execute those gates.

Unverified: actual browser paint of escaped-ID selectors and marker/clip references, real SVG viewport/font/text measurements, draw geometry under all supported transforms/instances, memory/render resource behavior, production renderer compatibility, Host adoption/native load, audiovisual quality, and final human acceptance. Re-review is scoped to the SHA256 values listed above; later edits require another byte-specific review.
