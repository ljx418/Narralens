# Portable runtime license/type delta: independent read-only review

Result: no new concrete blocking defect identified. The diagnostic field typing is compatible with the previous lifecycle review, and the runtime change is a safe fixed license-comment prefix with an unchanged executable body. This is not a127-test pass, new Linux/full-film render, formal adoption, audio or human acceptance.

No production files modified and no build/test/browser/render/service command executed. This reviewer read files and performed an in-memory text/hash comparison only.

## Stable hashes

The four changed implementation/provenance file hashes were identical on first and final read:
- src/host/render/native-renderer.ts d856ee5d1d4980aabd73618a35d0485d5363e8bfe31528345bb1c2d44046e6d5
- tools/build-datamagic-recipe.mts e3eb629a9211e4a0cc20e467e60d835a2c20a24428e9fd2dbaeff52af7f4f742
- src/host/render/recipes/datamagic/PROVENANCE.json dcde021fd023945e0004114bdda939cc8c09df18a2078e3173d914730dbe755c
- src/host/render/recipes/datamagic/runtime.generated.ts 39bd13f42a956875b7ebf355423a7f69bd6181c56eebd156f0389ab49ca0b42a

Supporting files:
- DataMagic LICENSE acfbd64c319f71042e0559a36bda928901aaf6b30d3c6fe0459ae880b1bbeb20
- React LICENSE and react-dom LICENSE each da6d3703ed11cbe42bd212c725957c98da23cbff1998c05fa4b3d976d1a58e93
- B/nl-004-compat/portable-license-proof.json 42a6bad6d8a27278a40fe3461c7c44f5839d198bce23d173f21875de48d5909e
- B/nl-004-compat/before/runtime-before-portable-license.js 71ecc40b50f2d9a2ab5565949ac4324871fa29de60426c7bec995ce608229c56

Paths above use W=/mnt/c/workSpace/videoWorkLine/Narralens-agents/main-integration and B=/mnt/c/workSpace/videoWorkLine/Narralens/docs/execution.

## Type correction

native-renderer.ts:346 now explicitly declares `#onStderr: ((chunk: string) => void) | undefined`. Constructor assignment can legally receive absence under exactOptionalPropertyTypes. The assignment, trusted constructor boundary, bounded callback delivery/catch and exit/cancellation logic remain as previously reviewed. It adds no client field, executable callback input, file write or result mutation. MAIN reports diagnostics-tsc-02 exited0; this reviewer did not rerun it.

## Portable notice closure and safety

build-datamagic-recipe.mts approximately37-41 reads the fixed local DataMagic license and checks its digest against provenance. It then reads each fixed runtime dependency's local license and checks the dependency digest before including its name/version and complete text. The dependency list is repository provenance, not author Storyboard input. The code rejects `*/` in the combined notice, prefixes one `/*! ... */` block, and retains the existing unsafe script-boundary check on the complete resulting runtime. License text therefore cannot terminate the comment and create executable content. No arbitrary external license or JS URL was added.

This reviewer independently decoded DATAMAGIC_RUNTIME from the generated TypeScript string, removed exactly its first block-comment prefix and compared the remainder to the saved old JS. They are byte-for-byte equal; SHA256 of the executable body is71ecc40b50f2d9a2ab5565949ac4324871fa29de60426c7bec995ce608229c56. All three full license notices were found in the prefix. The complete new runtime SHA is c5c7e6f9a54325818e007f5e75e14f15691e0a1de54c4e5e07449ce385549002, matching portable-license-proof.json. The DataMagic actual license hash also matches the new provenance field, and the two dependency actual file hashes match their pinned fields.

Because the emitted runtime string and its SHA include the notice, Assembler's fixed local runtime file and PreparedDraftVerifier's exact rebuild naturally include the same prefix; license text travels with the portable staged JS rather than remaining only in the source tree. Old prepared bytes with the old runtime cannot be silently equated to the new candidate by refreshing caller hashes; the exact generated-byte verifier still applies. The notice does not alter the earlier60/84-frame timing fix, animation state, data or row logic, and it does not restore an arbitrary author JS entry point.

## Remaining boundaries

Retaining these three MIT notices is an inspected packaging fact, not a general legal audit of all project assets or dependencies. The final127 related checks and new Linux full-source preparation were running when assigned; no result is predeclared here. The supplied static program-body proof supports a comment-only change without rerendering for behavioral comparison, but it does not prove a new full video exists or has passed decode/visual/audio checks.

Previous storage-visual review remains limited to actual selected Linux short-clip frames and explicitly rejects the current damaged C candidate as a visual baseline. No pixel identity is required with a defective reference. New full83-second output must independently complete decode and actual-frame review before any full-film quality conclusion.
