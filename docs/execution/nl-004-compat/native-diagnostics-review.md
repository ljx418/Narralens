# NativeRenderer local diagnostics: independent read-only review

Result: no concrete blocking defect identified in this diagnostic-only delta. No client/API exposure, new filesystem write target, worker pin change or exit/cancellation bypass was introduced. This is not evidence of a successful full-film render, Linux comparison, media decode, formal adoption or human acceptance.

Read-only: inspected the two source/test files, exact diff against the saved before source, production call sites and saved nine-test log. Ran no tests, browser, renderer, service or heavy command. Did not read tokens or modify repository source.

## Stable input hashes

Initial and final SHA256s were identical:
- W/src/host/render/native-renderer.ts 682dff07891ee1c27b999cb35bffac61e966801ca8215b95119bfda7e900ad66
- W/tests/agent-driven/media/native-renderer-diagnostics.test.ts a3cee1c77c9532547b211cd47638b8de4b7cdaf59e2d47b1a1ec029a015d3474

Reference:
- B/docs/execution/nl-004-compat/before/native-renderer-before-diagnostics.ts 591c30235a12df42a0234ad9bdf3bf09975864db818ca2b4ed2484a4ca8c829f
- B/docs/execution/nl-004-compat/renderer-diagnostics-tests.txt a246409e78f1aec445c4ae4d1ccbece74e460c3ab519c2a14595ff94b052f795

W=/mnt/c/workSpace/videoWorkLine/Narralens-agents/main-integration; B=/mnt/c/workSpace/videoWorkLine/Narralens.

## Diagnostic boundary

native-renderer.ts approximately345-351 adds a private optional observer supplied only through trusted constructor dependencies. The render request/response wire, worker request file contents, renderer options, worker executable path and environment are unchanged. Existing production NativeRenderer call sites in preview-prepared-source.ts and created-render-processor.ts do not acquire a client-selectable callback.

At approximately408-416, text is truncated to the remaining existing MAX_LOG_BYTES retention limit before both appending to retained stderr and invoking the observer. The observer does not receive additional trailing log volume after that limit. Its synchronous exceptions are caught locally, so they cannot skip awaitChildExit or the later cancellation/exit-status checks. A diagnostic callback can intentionally abort through an existing AbortSignal owner, and the cancellation test confirms that path retains group_settled=true.

The callback receives raw local stderr rather than the redactRoots() version used in a missing-response error. This is appropriate only for the documented trusted-local observer and must not be described as a sanitized client log API. No inspected client route forwards it. Existing MAX_LOG_BYTES enforcement uses string.length/slice (UTF-16 code units), so it is the same bounded retained-text limit as before, not a new strict encoded-byte guarantee; the new ASCII test does not prove a different byte-based contract.

As with any trusted synchronous observer, it must return promptly; catch protects thrown exceptions, not an intentionally blocking callback. No untrusted author/client callback construction was found, so this is a dependency contract boundary rather than a demonstrated new vulnerability.

## Lifecycle and validation

All logic after stderr collection remains unchanged: awaitChildExit still governs timeout/cancellation/group settlement; signalled or unsettled groups still fail; a missing response still produces RENDER_NO_RESPONSE with retained diagnostics; response failure remains failure; and an ok response cannot override unsuccessful renderer exit. No new out_path, staging write, cleanup command or result mutation was introduced by the observer.

The three new tests launch real small local diagnostic children. They cover retention truncation while preserving RENDER_NO_RESPONSE; an observer that throws while the child group settles; and cancellation triggered after a live diagnostic arrives while preserving NativeRenderCancelled/group_settled. They do not pretend these diagnostic children perform a native render. Saved renderer-diagnostics-tests.txt records six existing lifecycle tests plus three diagnostic tests passing (9/9). This reviewer read the definitions/log without rerunning them.

## Remaining evidence boundaries

The reported83-second C-drive attempt timed out; settled process groups and no guard leftovers do not establish a complete output. Partial-file removal cannot be relabeled decode PASS. The short C-drive baselines, pending DataMagic timing and planned Linux-drive same-source/config comparison require their own completed receipts; no future performance result or successful full-film/native acceptance is signed by this review.
