# NL-011 materialize Host runtime graph disposition R1

Date: 2026-12-13 (Asia/Shanghai)  
Status: `DISCOVERY_EVIDENCE_ONLY / SOURCE_LOCK_REGISTRY_OPEN / H5_NO_GO`

## Bound input

The bounded TypeScript compiler-API scan starts at the actual integration-tree entry `docs/execution/nl-011-queue-recovery/nl011-v2-materialize-host-driver.ts` and follows value imports, literal dynamic imports, and literal `require()` calls. The script and output are:

| Artifact | SHA-256 |
|---|---|
| `NL011_RUNTIME_GRAPH_SCAN_MAIN_R1.mjs` | `f6b4d9f70303e89b969f5a47602eecdadd80fb4dd9c15414f9395eb342c3ee3e` |
| `NL011_RUNTIME_GRAPH_DISCOVERY_MAIN_R1.json` | `52963d31d8e2e6d43f2d7215022d3f35914508bfd7db915c894015161a45e680` |

Observed source tree: branch `agent-driven/main-a-integration`, HEAD `fe665c32c491d2acc526fa4f05d334e58e436841`, status snapshot 466 entries / 24,838 bytes, SHA-256 `b4afaeed23d247047950c9f266caa63b2f216caf4b6b44b62bb38716687bfc3e`. These hashes identify this dirty-tree observation only; they are not a freeze.

## Results and exact limits

The scan found 314 locally resolved runtime-reachable nodes, 1,401 runtime import edges, 644 type-only edges, 22 external specifiers, and 9 non-literal dynamic import sites. The result is broader than the R7/R8/R9 28/32/33-row source-lock sets. This confirms that the old lock-size assertion cannot establish source closure. It does **not** establish that all 314 nodes belong in the normative lock: the `server.ts` composition root loads capabilities beyond the specific R7 acceptance assertions, and static import reachability is not call-graph or assertion reachability.

The nine unresolved sites are bounded to five current production files:

| File | Lines | Dynamic target family | Required classification before a new lock can close |
|---|---:|---|---|
| `src/adapters/openfilm/openfilm-upstream.ts` | 275, 948 | Pinned OpenFilm seam module and folder-server module under the resolved vendor root | Bind each target to the exact pinned upstream commit, relative module path, and the guard that verifies it |
| `src/host/m5/openfilm-studio-supervisor.ts` | 257 | Studio server module under configured vendor root | Bind the fixed module path, upstream identity, and configuration source |
| `src/host/agent-driven/prepared-draft-verifier.ts` | 194–195 | Upstream `film-doc.mjs` and pinned subtitle-style module | Bind exact source bytes/commit and the corresponding production assertion |
| `src/host/m5/openfilm-native-expected.ts` | 611, 617 | Verified expected-projection and pure-library modules | Trace `verified` path construction back to the selected pinned upstream files and the assertions consuming them |
| `src/host/render/native-draft-assembler.ts` | 29–30 | Upstream `film-doc.mjs` and subtitle-style module | Bind exact source bytes/commit and the assembler assertions consuming them |

The source hashes for those five files are in the graph JSON. All nine locations remain explicit unresolved dynamic edges in this discovery artifact; the table classifies their target families from source inspection, but does not convert them into frozen lock entries.

## Required next registry shape

Do not add all 314 nodes by count or keep appending one omitted file per review. Rebuild one registry with a row per acceptance assertion and the relation:

`assertion → production symbol → direct/transitive consumer → source identity → test assertion → unique command/evidence`

Each source/edge then receives exactly one disposition: `ASSERTION_RUNTIME`, `PINNED_EXTERNAL_RUNTIME`, `BUILD_OR_FIXTURE_INPUT`, `TYPE_ONLY`, or `COMPOSITION_ONLY_WITH_RATIONALE`. The registry must generate or validate the source lock, CAND/PREP input, F-2-02, command templates, and count/digest assertions. Every non-literal import above must resolve to an exact pinned module identity or remain an explicit blocker. `revision-store.ts` must be traced as a consumer of the media-capacity default, not inferred from the constant's declaration.

## Gate consequence

This artifact explains the R9 source-lock/template mismatch and gives a repeatable graph for closure work. It does not repair R9, freeze a successor candidate, prove tool identity, prove `tool.version` database-close/reopen readback, authorize PLAN/H5, or establish NL-011 PASS. R9 remains `NOT PASS (B1/M1)`; H5 remains `NO-GO / NOT_RUN`. A complete registry and candidate still require a fresh freeze and an unparticipating independent review before MAIN can consider any next gate.
