# DataMagic P1 repair: independent read-only targeted re-review

Result: the reported exact-24-frame runtime-spacing P1 is closed for the frozen candidate below. No new concrete blocking issue identified in this targeted change. This is not a complete NL004 external review, human/aural pass, new native MP4 pass or formal adoption.

No source edits, test execution, browser launch, renderer, model or service task was performed by this reviewer. The browser results below are saved MAIN evidence whose probe and inputs were read, not independently executed.

## Frozen bytes

B/docs/execution/nl-004-compat/review-input-hashes.json SHA256=c1a8ebafca1da11b2819f96a328937f4ed12508d800f5e929ed00ec351a03059.

All 21 listed actual files were hash-checked at the beginning and end of this re-review: zero mismatches both times. Old manifest/runtime remain separately preserved for the failure comparison.

Changed closure:
- tools/build-datamagic-recipe.mts d4d754c6fda4e1518fd3e96c28d933fbbf9dacd9444ddd66e6526bc2c1bf04d9
- src/host/render/recipes/datamagic/sceneTiming.ported.txt a759ab296e284eb58e7ec55de66c7a33e58aff64d3b005bbf3cf7243d01fadf4
- src/host/render/recipes/datamagic/runtime.generated.ts 9e47d070c1bdd40a62a0dade3183f5f3bcb4f060c20410713e45e243d31a5e97
- tests/agent-driven/media/datamagic-ranked.test.ts 674500d3930b4778fd35c2729647f6bf7146f51111569d6ff88f84c9de995551

The immutable upstream component/timing files continue to match the same previously reviewed hashes. The source pin and MIT notices remain retained; this is an explicit local port adaptation.

## Why the P1 is resolved

The compiler already requires integer row frames with at least24 frames between starts. Generator entry derives runtime row.at only as row_frames/30. The timing port now compares `Math.round((time - previousTime) * 30) < 24` instead of subtracting floating seconds against0.8 (build tool approximately22-23; timing port17). A true24-frame difference distorted only by IEEE floating representation reconstructs to24. A true23-frame difference reconstructs to23, and the authoritative compiler rejects it anyway. No arbitrary fractional author timing field is introduced. Within the bounded30fps scene domain, this reconciles the two validation rules rather than weakening author timing constraints.

The inherited animation-duration test still uses seconds, but the compiler separately enforces24-frame row animation plus45-frame final hold, so its ordinary edge cannot reproduce the old spacing threshold ambiguity. The reviewed repair does not change row values, labels, rank ordering, reveal times, geometry or source authority.

The generator's draw() now verifies that `.recipe-stage` exists after synchronous React rendering and throws if the component did not render. This prevents later frame calls from quietly producing an empty recipe after a React render failure. External probe checks also capture browser page errors rather than relying solely on film.ready. The initial ready promise alone is still not proof of successful DOM, and this review does not treat it as such.

## Before/after evidence assessment

adjacent-before-02-result.json records the actual preserved old-runtime failure for legal60/84-frame starts, including repeated 'Reveals must be at least0.8 seconds apart.' page errors and browser_closed=true. The earlier ready-only probe is an insufficient check and must not be cited as a meaningful old-runtime pass; MAIN has preserved it as historical evidence.

The inspected adjacent_frame_probe.py attaches pageerror before navigation, blocks HTTP/HTTPS, awaits film.ready, explicitly calls film.frame(2.8), waits for error delivery, requires no page errors and exactly one `.recipe-stage`, then closes the browser. adjacent-after-result.json records PASS for the same60/84-frame input and browser_closed=true. This combination demonstrates the specific compiler/runtime boundary that was missing from the previous broad passing sample tests. It is sufficient saved functional evidence to close this P1 when combined with the reviewed source repair. The direct unit regression also retains the legal60/84-frame compile case; it alone would not have proven runtime behavior.

## Remaining boundaries

The new final118-test run, typecheck, runtime regeneration check and broad browser checks were reported in progress when this task was assigned; this report does not predeclare their outcome. Any later manifest/source drift requires another check. Existing source/plan/Assembler/Verifier findings in the previous integration report remain applicable except that its open P1 is superseded by this closure.

Production browser v2 frames and source closures are not a new NativeRenderer MP4. Actual full video playback, audio/subtitle alignment, exhaustive author text combinations, production project registration, Run/Coordinator adoption, native ack and human acceptance remain outside this targeted re-review.
