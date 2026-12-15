/**
 * NL-010 · personal-research-film v2 · the source identity of the migration.
 *
 * The receipt's `migration_sha256` used to name the SQL fragment alone. That is not
 * enough: the SQL is a quarter of the behaviour, and a migration that runs different
 * control flow over the same SQL is a different migration. The identity therefore
 * covers the whole control implementation - the modules that decide what the v2
 * migration does, what it writes and what the v2 verifier accepts - together with the
 * exact bytes of the versioned SQL it executes.
 *
 * The covered set is not a hand-picked list. It is the **local import closure** of the
 * v2 migration: every local module that the v2 migration's control implementation
 * imports, followed transitively. The closure is recomputed from the bytes on disk and
 * compared with the published list, so the list cannot quietly stop being the closure:
 * a new import that reaches a module outside the set makes the build gate fail, and a
 * covered module that the closure no longer reaches fails as well. Nothing is excluded
 * - the exclusion list is empty - because an exclusion is only as good as the proof
 * that the module cannot affect the migration, and the closure needs none.
 *
 * The closure is read from the TypeScript syntax tree, not from the text. A scanner
 * that reads text has to guess where a comment ends, and it guesses wrong: a
 * block-comment delimiter inside a string literal swallows the import statement that
 * follows it, and the dependency disappears from the set. That is the one failure a
 * pin cannot detect, because the file that was dropped was never in the pin to begin
 * with. The compiler's own parser has no such blind spot - a string literal is a
 * string literal and a comment is a comment, whichever comes first - and the scanner
 * fails closed when it meets a file it cannot parse or an import form it does not
 * understand.
 *
 * The closure is computed twice, and the difference between the two is published
 * rather than hidden. The **runtime import closure** is the set of modules the v2
 * migration can actually load: the value imports, the side-effect imports and the
 * literal dynamic imports, followed transitively; `import type` is erased by
 * TypeScript, so a type-only edge loads nothing. The **covered set** is the runtime
 * import closure plus the members named in
 * {@link V2_SOURCE_RETAINED_SUPERSET_MEMBERS}. It is therefore a complete *superset*
 * of the runtime closure, and the one member it carries beyond it is named, hashed
 * and published - a reader never has to guess why a file is in the manifest. A
 * superset is the safe direction: an extra file can only make the pin stale when it
 * did not have to, while a missing file would let a changed module keep a valid
 * receipt.
 *
 * The scheme has to survive one awkward fact: the identity is pinned inside one of the
 * files it covers. A digest that contains itself has no solution; a digest that
 * contains a *placeholder* for itself does. The normalisation below replaces the one
 * digest slot with a fixed placeholder before the file is hashed, so the identity is a
 * fixed point: writing the computed digest into the slot does not change the identity,
 * and nobody has to iterate to find it.
 *
 * Everything else is deliberately boring:
 *
 *   - the SQL is hashed as its exact bytes; no normalisation touches it;
 *   - the per-file digests and the identity are published in a versioned manifest,
 *     `contracts/agent-driven-a.v2.source-manifest.json`, so a reviewer can read what
 *     is covered without running anything;
 *   - the identity is recomputed from the bytes that are actually on disk, which on the
 *     shipped code path are the bytes that actually execute: the Host runs from
 *     `tsx src/host/start.ts`, and `vite build` only builds the workbench front end.
 */

import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { posix } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import type * as ts from 'typescript';
import { canonicalJson, sha256Hex } from '../creative/digest.js';

/** The manifest format tag. */
export const V2_SOURCE_MANIFEST_FORMAT = 'narralens.research-v2.source-manifest@1';
/** The manifest version. A change of the covered set is a version change. */
export const V2_SOURCE_MANIFEST_VERSION = 4;
/**
 * What the covered set is, in the words the manifest publishes.
 *
 * The covered set is the runtime import closure of the v2 migration's control
 * implementation, plus the members named below. It is never smaller than the runtime
 * closure.
 */
export const V2_SOURCE_CLOSURE_SEMANTICS = 'runtime-import-closure-plus-named-superset';
/** Where the versioned manifest lives, relative to the repository root. */
export const V2_SOURCE_MANIFEST_PATH = 'contracts/agent-driven-a.v2.source-manifest.json';
/** The versioned SQL the v2 migration executes, relative to the repository root. */
export const V2_SOURCE_SQL_PATH = 'contracts/agent-driven-a.v2.migration.sql';

/**
 * The entry points of the v2 migration's control implementation.
 *
 * The closure is computed from these three modules:
 *
 *   - `research-template-v2-schema.ts` is the migration and the chain verifier;
 *   - `research-template-v2-identity.ts` is this file: the identity covers the rule
 *     that computes it, not only its inputs;
 *   - `agent-schema.ts` decides *when* the v2 migration runs and when the v2 verifier
 *     runs instead of the v1 one, so it is part of the control flow.
 *
 * The SQL is not an entry, because it is not imported: it is read as a file, and it is
 * covered separately, by its exact bytes.
 */
export const V2_SOURCE_CLOSURE_ENTRIES = [
  'src/host/agent-driven/agent-schema.ts',
  'src/host/agent-driven/research-template-v2-identity.ts',
  'src/host/agent-driven/research-template-v2-schema.ts',
] as const;

/**
 * The implementation files the identity covers.
 *
 * The rule is the dependency closure, and the closure is verified rather than
 * asserted: {@link v2SourceClosure} recomputes it from the bytes on disk, and the
 * build gate refuses to pass when this list is not that closure plus the named
 * members of {@link V2_SOURCE_RETAINED_SUPERSET_MEMBERS}. The list is therefore the
 * *published* form of a mechanical fact, and a reviewer can read it.
 *
 * It is worth being explicit about what the closure contains and why it is that
 * large. The v2 migration runs on a connection the revision store owns, and it
 * rebuilds the historical chain in a scratch database that the revision store also
 * owns. The revision store is a large module, and it imports the modules of the Host
 * it serves. Those imports are the closure's long tail: the cover producer, the
 * explainer, the render recipes, the contract validator, the impact store. None of
 * them is on the v2 path in the sense of "the v2 migration calls it", but every one
 * of them is loaded before the v2 migration can run, and a change to any of them
 * changes the bytes that are on the disk the migration is verified against.
 *
 * MAIN's ruling for this repair is that the identity binds the complete executable
 * dependency closure, and that nothing is excluded without a proof of behavioural
 * irrelevance. The proof that was available for the long tail was a *narrative* - "the
 * v2 path never calls it" - and a narrative is not a pin. The closure is included
 * whole instead. The cost is honest and worth stating: the pin has to be regenerated
 * whenever any covered file changes, and `pnpm build` fails until it is.
 *
 * The list is sorted so the manifest is stable, and it is part of the hashed bytes of
 * this file, so adding or removing a covered file changes the identity.
 */
export const V2_SOURCE_IMPLEMENTATION_PATHS = [
  'contracts/agent-driven-a.registry.json',
  'contracts/agent-driven-a.schema.json',
  'src/contracts/agent-driven-types.ts',
  'src/contracts/agent-driven-validator.ts',
  'src/contracts/prepared-preview.ts',
  'src/contracts/title-candidate-contract.ts',
  'src/host/adoption/adoption-store.ts',
  'src/host/agent-driven/agent-schema-definition.ts',
  'src/host/agent-driven/agent-schema.ts',
  'src/host/agent-driven/created-publication-identity-store.ts',
  'src/host/agent-driven/created-publication-recovery-files.ts',
  'src/host/agent-driven/created-source-adoption-store.ts',
  'src/host/agent-driven/created-source-impact-store.ts',
  'src/host/agent-driven/created-source-ports.ts',
  'src/host/agent-driven/created-source-publisher.ts',
  'src/host/agent-driven/created-task-store.ts',
  'src/host/agent-driven/local-media-probe.ts',
  'src/host/agent-driven/personal-template-schema.ts',
  'src/host/agent-driven/personal-use-policy.ts',
  'src/host/agent-driven/product-sqlite-repository.ts',
  'src/host/agent-driven/publication-cleanup.ts',
  'src/host/agent-driven/research-template-schema.ts',
  'src/host/agent-driven/research-template-v2-identity.ts',
  'src/host/agent-driven/research-template-v2-schema.ts',
  'src/host/agent-driven/retained-source-tree.ts',
  'src/host/api-error.ts',
  'src/host/assets/media-validator.ts',
  // Reached by the runtime import closure since `fixed-workflow-service.ts` began
  // importing `./review-scope.js`; `review-scope.ts` reaches `chapter-identity.ts`.
  'src/host/creative/chapter-identity.ts',
  'src/host/creative/creative-closure.ts',
  'src/host/creative/creative-service.ts',
  'src/host/creative/digest.ts',
  'src/host/creative/execution-guard.ts',
  'src/host/creative/execution-profile.ts',
  'src/host/creative/explainer-semantic-roles.ts',
  'src/host/creative/fixed-workflow-service.ts',
  'src/host/creative/product-facts.ts',
  'src/host/creative/product-repository.ts',
  'src/host/creative/research-execution-budget.ts',
  'src/host/creative/research-inputs.ts',
  'src/host/creative/research-plan-v2.ts',
  'src/host/creative/review-scope.ts',
  'src/host/creative/time.ts',
  'src/host/creative/title-authority.ts',
  'src/host/creative/trusted-context.ts',
  'src/host/creative/trusted-grant.ts',
  'src/host/creative/workflow-route-binding.ts',
  'src/host/creative/workflow-route-storyboard.ts',
  'src/host/engine/engine-binding-store.ts',
  'src/host/engine/source-digest-v1.ts',
  'src/host/impact/impact-canonical.ts',
  'src/host/impact/impact-store.ts',
  'src/host/job-defaults.ts',
  'src/host/media-admission.ts',
  'src/host/media/cover-candidate-media.ts',
  'src/host/media/project-cover-candidate.ts',
  'src/host/media/project-cover-private-read.ts',
  'src/host/media/project-cover-producer-authority.ts',
  'src/host/media/project-cover-production.ts',
  'src/host/media/project-cover-roots.ts',
  'src/host/projects/job-kind-migration.ts',
  'src/host/projects/migration-store.ts',
  'src/host/projects/operation-idempotency-store.ts',
  'src/host/projects/project-creation-store.ts',
  'src/host/projects/revision-store.ts',
  'src/host/projects/sealed-backup-authority.ts',
  'src/host/projects/snapshot-store.ts',
  'src/host/projects/sqlite-startup-seam.ts',
  'src/host/proposal-comparison-receipt.ts',
  'src/host/render/datamagic-ranked-recipe.ts',
  'src/host/render/explainer-causal-label.ts',
  'src/host/render/explainer-chain-authoring.ts',
  'src/host/render/explainer-scene-compiler.ts',
  'src/host/render/explainer-source-adapter.ts',
  'src/host/render/media-process-policy.mjs',
  'src/host/render/recipes/datamagic/runtime.generated.ts',
  'src/host/render/snapshot-copy.ts',
] as const;

/**
 * The local dependencies the identity deliberately does not cover.
 *
 * The list is empty, and it is published empty on purpose. An exclusion is a claim
 * that a module cannot affect the migration, and the only proof of that claim that
 * survived review was a narrative - "the v2 path never calls it" - which is a
 * statement about the reader's trust rather than about the bytes. Binding the whole
 * verified closure costs a wider pin and buys a claim that is mechanical: every byte
 * that can be loaded before the v2 migration runs is inside the identity.
 *
 * The list is inside this file, so it is inside the identity: adding or removing an
 * exclusion changes the identity and invalidates the pin.
 */
export const V2_SOURCE_EXCLUDED_DEPENDENCIES: readonly string[] = [];

/**
 * The covered files that the runtime import closure does not reach.
 *
 * The covered set is allowed to be larger than the runtime import closure - that is
 * the safe direction - but it is not allowed to be larger *silently*. Every file it
 * carries beyond the runtime closure is named here, published in the manifest, and
 * checked by the build gate: a covered file that is neither in the runtime closure
 * nor in this list fails the build.
 *
 * Today the list holds one member. `src/contracts/agent-driven-types.ts` is the
 * frozen DTO contract of the agent-driven surface; the only edge into it from the
 * covered set is a type-only import in `src/contracts/title-candidate-contract.ts`,
 * and TypeScript erases that import, so the shipped transform never loads the module.
 * It is kept anyway, for two reasons. MAIN's ruling was to pin the whole closure and
 * not to shrink the identity to remove a file, and a DTO contract that the covered
 * modules are written against is part of what the migration's control implementation
 * means even when the compiler erases the edge. Hashing it can only make the pin
 * stale when it did not have to; dropping it could let a changed contract keep a
 * valid receipt.
 *
 * The list is inside this file, so it is inside the identity: adding or removing a
 * retained member changes the identity and invalidates the pin.
 */
export const V2_SOURCE_RETAINED_SUPERSET_MEMBERS: readonly string[] = [
  'src/contracts/agent-driven-types.ts',
];

/**
 * The placeholder the digest slot is replaced with before a file is hashed.
 *
 * Sixty-four zeros: it is the same length as a digest, so the normalised file has the
 * same shape as the original, and it is obviously not a digest anybody could pin.
 */
export const V2_SOURCE_IDENTITY_SLOT = '0'.repeat(64);

/**
 * The pinned identity of the v2 migration control implementation.
 *
 * This is the one self-reference in the scheme, and it is the reason the
 * normalisation exists: the value here is replaced by a fixed placeholder before this
 * file is hashed, so the identity does not depend on its own value. Changing the
 * implementation, the SQL or the covered set changes the identity and therefore
 * invalidates this pin, which is what makes a stale pin detectable.
 *
 * Regenerate it with `tsx tools/build-research-v2-source-identity.ts`.
 */
export const V2_SOURCE_IDENTITY_DIGEST = 'bbc2e278527d2588b9e141a50b97eda0ded5bbebb53018ab839922beb7751b48';

/* ------------------------------------------------------------------ the published identity set */

/**
 * The identity that was published and independently reviewed before this tree changed.
 *
 * It is recorded here WITH the manifest that describes it, so that a database migrated
 * by THAT implementation still verifies after the implementation moved on. The manifest
 * is the audit trail: it names every member the identity covered and the digest of each
 * member's bytes, and it is the very manifest that was published on disk
 * (`contracts/agent-driven-a.v2.source-manifest.json`, SHA-256
 * `b69af193844c02e7aa49b49380dc912d1c51151ec2840df7d0771943c842c4f0`) and independently
 * recomputed, file by file, by the NL-010 review
 * (`docs/execution/nl-014-consolidated-acceptance/NL010_V2_MISSING_RECEIPT_GUARD_INDEPENDENT_REVIEW.md`).
 *
 * It is a RECORD and not a pin. Nothing regenerates it, the current tree does not answer
 * to it, and it grants the current tree nothing: it only says that an identity that was
 * published once, and reviewed, is still a published identity.
 *
 * The digest is PINNED to the reviewed value and the manifest is CHECKED against it:
 * the registry entry is not trusted, it is recomputed. A manifest that does not hash to
 * the digest it claims is not evidence of an identity, so the module refuses it rather
 * than believing it.
 */
export const V2_PUBLISHED_HISTORICAL_IDENTITY_DIGEST =
  'aaab316f7308064ab94d3534c185fcd90881550852033236951b10dea35be4e5';

export const V2_PUBLISHED_HISTORICAL_MANIFEST_FORMAT = 'narralens.research-v2.source-manifest@1';
export const V2_PUBLISHED_HISTORICAL_MANIFEST_VERSION = 4;
export const V2_PUBLISHED_HISTORICAL_CLOSURE_SEMANTICS = 'runtime-import-closure-plus-named-superset';
export const V2_PUBLISHED_HISTORICAL_RETAINED_SUPERSET_MEMBERS: readonly string[] = [
  'src/contracts/agent-driven-types.ts',
];
export const V2_PUBLISHED_HISTORICAL_MANIFEST_FILES: readonly (readonly [string, 'sql' | 'implementation', string])[] = [
  ['contracts/agent-driven-a.v2.migration.sql', 'sql', 'f4c91f839f5200aed9deb9c128bdc174e0e57ed0e50d4f9ddc7cacd1f50ce12d'],
  ['contracts/agent-driven-a.registry.json', 'implementation', '52b9c82622063a5a11662c189f4da0fa3653ab4bb866f2b3a9a7816ed07b37d6'],
  ['contracts/agent-driven-a.schema.json', 'implementation', '368123d67c92f1db5ac231128227c9fcdc7eaad91502e5c6f712e749f05dc83c'],
  ['src/contracts/agent-driven-types.ts', 'implementation', '698346bba6e7c72fc037d5e127a1750ccb534b7dc303e236bd03fdc8ae5c5d35'],
  ['src/contracts/agent-driven-validator.ts', 'implementation', 'f11a68bad982b7914e73f396ce48e99195ffc8fa88e842f137ffabf31900ea73'],
  ['src/contracts/prepared-preview.ts', 'implementation', '7da67257dd016fa4aeff34ca418642467ec0a999b91d518eda0a507ebed8c6c0'],
  ['src/contracts/title-candidate-contract.ts', 'implementation', 'a1ce5969acfb4985c1351a0030952c7fca0b1b1eec92c0c73d4515eb51c6802a'],
  ['src/host/adoption/adoption-store.ts', 'implementation', '69d14cb3f35677add972a05e1cf6d62417fa4356acc967238305af89660ce474'],
  ['src/host/agent-driven/agent-schema-definition.ts', 'implementation', 'f79a768fd617ed0459b0949613408f07227106acfc2dbf2eb79d63b534e58391'],
  ['src/host/agent-driven/agent-schema.ts', 'implementation', 'ed12afe8e3d9e8db82c897821ad6015070225df3205f33e531bded633a7a6821'],
  ['src/host/agent-driven/created-publication-identity-store.ts', 'implementation', '9bfaa65813117a25189c5b5f6156146ed75ed7f3b53c3023bcf10c117b713601'],
  ['src/host/agent-driven/created-publication-recovery-files.ts', 'implementation', '3fb41e83611f6e2e8557f4229e714786f584ca01c162cdb378ffb08b6cd4b330'],
  ['src/host/agent-driven/created-source-adoption-store.ts', 'implementation', 'ff2c6a0ce18b38169071a4c27c38359ec18d79bd95ce2f52d9c78bacd3df3a01'],
  ['src/host/agent-driven/created-source-impact-store.ts', 'implementation', 'f1cb2d87b21dd5177c2ea29e214a0d89c46868eaa5a255cd6debe4cf4f72a3b1'],
  ['src/host/agent-driven/created-source-ports.ts', 'implementation', 'ce5ecee5dd2d46e1f333d4337209fd1ae01ca011eb04ea9f0040e22296af12e0'],
  ['src/host/agent-driven/created-source-publisher.ts', 'implementation', '66ccdbe83b1d6530727e7165f8cc2f4de9fe42e74a7eed6e709a3ab7a012d0fa'],
  ['src/host/agent-driven/created-task-store.ts', 'implementation', '0973e1cb13faf76d014a767b6e5baf10445c3f40e79b7e55ffd5abbd544fdc72'],
  ['src/host/agent-driven/local-media-probe.ts', 'implementation', 'f2b0c7492161c5e6c564bc5a9d2b21b206e603e74010bebf1ccb17b27560cd68'],
  ['src/host/agent-driven/personal-template-schema.ts', 'implementation', 'c4f4a1dff223f38f5fa14508455227559223f0bd2d340e30045cd51fbf976951'],
  ['src/host/agent-driven/personal-use-policy.ts', 'implementation', '1b1c0eb4c62570baba080b18dd0f6cd01e0dfc64574e601acdb35ef04dc165f9'],
  ['src/host/agent-driven/product-sqlite-repository.ts', 'implementation', 'd2233cae1669f42f3236cb793c7f4a2864bb9d2fc467be2bb56531cef09f9226'],
  ['src/host/agent-driven/publication-cleanup.ts', 'implementation', 'efeed36eba48c99501c3f0f3ebfe843604b756227a9e21f95ba7daebd96daecb'],
  ['src/host/agent-driven/research-template-schema.ts', 'implementation', 'c55e4eb038afd493a94aae602433e98b4797c169c9a8c2b4f692e8ab445b497c'],
  ['src/host/agent-driven/research-template-v2-identity.ts', 'implementation', '6b2be400496db4a49e37db31150f27023d446a078baa62bceea39683d50d584e'],
  ['src/host/agent-driven/research-template-v2-schema.ts', 'implementation', '9a2b6608073c966f125863599d22d84fe4913f4da4a614d3e40b39b3d9316289'],
  ['src/host/agent-driven/retained-source-tree.ts', 'implementation', '19e60f86e776738d4a42e47c0575aafda2e43f103046861cfd34fc4cad6b8a26'],
  ['src/host/api-error.ts', 'implementation', 'dcf09281e9e4de6c879cc0ab7f9cdd33c183443e2fcdf17aaf92bb3ca4a72df1'],
  ['src/host/assets/media-validator.ts', 'implementation', '160bb196b4222b982be645c5b1093ba0c55c03738f0ad041f1449bdda47ea8a1'],
  ['src/host/creative/chapter-identity.ts', 'implementation', 'c96646f3844f7526fa7fcaa953fc35d8737900fd71c36d2bb9eb567eba61198e'],
  ['src/host/creative/creative-closure.ts', 'implementation', 'd55c1a06ef542eaf1d1d1bf697231676d6f9e1819f312b4ddaf9329a3467b800'],
  ['src/host/creative/creative-service.ts', 'implementation', 'a2b755756adbf52cbecdd86a65f3f3c9cecf3c553aa55cbb3d2ddcf244bea9e5'],
  ['src/host/creative/digest.ts', 'implementation', '0a67cb54d1e7b5edf22a26dc8d23eb411da856d872f1f00ca3a8027375214e3d'],
  ['src/host/creative/execution-guard.ts', 'implementation', '088f0ef19f3518d964c239ead63e90144303e500f9633e7469dcbfab9f85924a'],
  ['src/host/creative/execution-profile.ts', 'implementation', '24199502f872b5aba3fb2c5631fdac73debe7f95f4b4cdea29c08afacf7a5bd2'],
  ['src/host/creative/explainer-semantic-roles.ts', 'implementation', 'f40ca82c210d9eae80ff46f744cb67e7f6cd1b71ab88d2bddfc861bc2d79c163'],
  ['src/host/creative/fixed-workflow-service.ts', 'implementation', 'be6ee489e4255fb37d88f6bee59e3f82d3ab6a195f38e5013df615dc78801126'],
  ['src/host/creative/product-facts.ts', 'implementation', 'de93e00c5478c17a20af4bb2ed1dafd654faa794b4b28d61e65a866df7913a64'],
  ['src/host/creative/product-repository.ts', 'implementation', '3643a0562db50167c70631db6d02cc04a111fcedfae6a1ef0695115c57f97a80'],
  ['src/host/creative/research-execution-budget.ts', 'implementation', 'ec03aa2d9d050aaa3ca05bb529654e56a915b2da5fee9d396a69315d751b685d'],
  ['src/host/creative/research-inputs.ts', 'implementation', '979cc8a4b45efaccb62b97fee7bf19b146c255ce881b0e474a7dba95b4e56044'],
  ['src/host/creative/research-plan-v2.ts', 'implementation', '6ee409326b1d04e44e1a71da4d8ce2e8a842798a48c0dc2f7d0c8a460fe3c2f6'],
  ['src/host/creative/review-scope.ts', 'implementation', '3d52eb0be6b4bd82402239ea326d60296e99f92eaeeb83f619bc1c78600432dd'],
  ['src/host/creative/time.ts', 'implementation', 'ac16fa3074d5cd0dd223abf3446ecc5be96ce9342f3a0d2aa75e842cc6b97e9f'],
  ['src/host/creative/title-authority.ts', 'implementation', 'f77fff2aaa700dfa65a9e53aa2ebf01bcfb0e7044676b70cdc2f8e60fd384320'],
  ['src/host/creative/trusted-context.ts', 'implementation', '7d899a4c7cdd9138a98f4e49ac2100a2d4d260d10ef888cad40a4aa4d4d67245'],
  ['src/host/creative/trusted-grant.ts', 'implementation', 'ef0f1255db36e2deea81afbb9e8608e288e5e49c0404525b9cb8ea95ff446167'],
  ['src/host/creative/workflow-route-binding.ts', 'implementation', 'a12850ee9c3afff203106d98c69d9e3983eb8d0d4f364a6746179dab9c19078d'],
  ['src/host/creative/workflow-route-storyboard.ts', 'implementation', 'ff055592eceaa1ba66f87a55df1a7c1cfca836c049b78ee6db47900866ef9cda'],
  ['src/host/engine/engine-binding-store.ts', 'implementation', '99dee875d8268e1c596dfab47ccfa520eb202a2f1e9be4093f9c07928b3d862d'],
  ['src/host/engine/source-digest-v1.ts', 'implementation', 'd32dfc433865865749efd5e5f44f00eceff27b93d7607603c5eb9233708c599d'],
  ['src/host/impact/impact-canonical.ts', 'implementation', 'd1ce88a5ecd705946fd25da8ced7876074f60e7912c5f16df1fe958d50195a81'],
  ['src/host/impact/impact-store.ts', 'implementation', '8570c74ee04e16b489b188217a653cfcc0f5184a0272f3ab98d159161bef517b'],
  ['src/host/job-defaults.ts', 'implementation', 'a97f1f4fb31b3743aa1016c2c2ac6b1200ff0e8d84e98451b9d63041d94b8582'],
  ['src/host/media-admission.ts', 'implementation', '499e75d1c94aecfacddeb826a1b13f68806793436c1b39347d21658f9856cefc'],
  ['src/host/media/cover-candidate-media.ts', 'implementation', 'adebe2e350e8ef4dd19e2bf25a4d88cc92044f9fb48b8b7435605399253e15f5'],
  ['src/host/media/project-cover-candidate.ts', 'implementation', 'a7c789abcfa185ef71f0a93c2386c0dd986a2ea322f254f11343147cdd448abd'],
  ['src/host/media/project-cover-private-read.ts', 'implementation', '404ffc6eca0df4820814885850f4b5a308b93875156bc4f7db07cfee488b4869'],
  ['src/host/media/project-cover-producer-authority.ts', 'implementation', '3a1e9810209522d5d5894b2754fb0c7a18d4b3d3b79ed81a775e7044f8fbf549'],
  ['src/host/media/project-cover-production.ts', 'implementation', '86d2095469293bdd328798a34bd5eaf2adac88c53216fb1815e4d276f10a99d2'],
  ['src/host/media/project-cover-roots.ts', 'implementation', '17d098e0214e1264486b0a2130e054db9d9b7add28f8893eb5f6e9a5a2966e57'],
  ['src/host/projects/job-kind-migration.ts', 'implementation', 'e0f5e6c8aeaf13ddd3dafbbedbf777db3e81c60524754b68cde11e0dde0f66f0'],
  ['src/host/projects/migration-store.ts', 'implementation', '772e12a56f6f21c889c4bdb3f0cfdbb26ba3e335ab5a7838cc43854844c4d590'],
  ['src/host/projects/operation-idempotency-store.ts', 'implementation', 'd7ac446fdd7007c023f86d15c98a385447c10e79788e8f9188d83b9b59dba24d'],
  ['src/host/projects/project-creation-store.ts', 'implementation', 'a69023b9d2e31d337706dc2393f113361614de0691b1f13f6cab3577ba80e19e'],
  ['src/host/projects/revision-store.ts', 'implementation', 'dae33c813a6e03d932230188b42b0d1e8fec8b03b87811d9f2cb4d35b356af8a'],
  ['src/host/projects/sealed-backup-authority.ts', 'implementation', '9c60abb5568db7a92d104160cd21a85fb7a119c8c18ed560ada8fd923c38808b'],
  ['src/host/projects/snapshot-store.ts', 'implementation', '2ad01b1340e80c3fef5f65922bc1a5c884f85d34dc9d2f5998a11f3de808cc32'],
  ['src/host/projects/sqlite-startup-seam.ts', 'implementation', 'b418a2f5a2c19958c8c48a7debd77aa486c5b94cd14ade7dfb16b64c90eb6a5a'],
  ['src/host/proposal-comparison-receipt.ts', 'implementation', 'a260a08e8a1a6a000d7e62a905248e04fe56683414a374a53dd815bd1cc26ee7'],
  ['src/host/render/datamagic-ranked-recipe.ts', 'implementation', 'e461d45cf9828ac6044ea991240b92636bc530dab03bbcf30dc8a7f8078ee34b'],
  ['src/host/render/explainer-causal-label.ts', 'implementation', '86750781cc4a43f1c2185080f1648f6e4cfb554231f9ca4c311b28860f8e29c3'],
  ['src/host/render/explainer-chain-authoring.ts', 'implementation', '8d62674d84737e96ccb369e851a97521e35f486c3af8149e51d3fab81b538acd'],
  ['src/host/render/explainer-scene-compiler.ts', 'implementation', '5f999ae87b8ea491c27be248aaf7bb9bc4a2aba255b1085adfe485d2201e9f10'],
  ['src/host/render/explainer-source-adapter.ts', 'implementation', '87bc801e55d23d4b4c49d4d7d9b17a0b93d4b6fac7cf7118337c9eacf3f5e260'],
  ['src/host/render/media-process-policy.mjs', 'implementation', '3d448ff79c497ee5e123f6931c554a716bc033088e05e701e1de42e48ae995bc'],
  ['src/host/render/recipes/datamagic/runtime.generated.ts', 'implementation', '39bd13f42a956875b7ebf355423a7f69bd6181c56eebd156f0389ab49ca0b42a'],
  ['src/host/render/snapshot-copy.ts', 'implementation', '4727d1227d54d38414d9c2b5e9c5bedd23bcb6d7548c4896df15bf8a1a4b8575'],
];

/** One published identity, with the manifest that describes it. */
export interface V2PublishedSourceIdentity {
  /** The identity digest this entry publishes. */
  readonly digest: string;
  /** The manifest of that identity: its members and the digest of each member's bytes. */
  readonly manifest: V2SourceManifest;
}

/**
 * The identity that was the CURRENT pin when this release was published.
 *
 * It is a RECORD now, in the same sense as {@link V2_PUBLISHED_HISTORICAL_IDENTITY_DIGEST}:
 * a database migrated by THAT implementation still verifies after the implementation
 * moved on. Unlike the older published identity, whose manifest is rendered from the
 * members recorded in this module, this one's manifest is kept as the very document
 * that was published - an immutable copy under `contracts/` - and it is accepted only
 * after that file's bytes hash to the digest recorded here AND the manifest's body is
 * recomputed to the identity it claims. Accepting a digest is therefore never a matter
 * of widening a list of digests: a file that was edited, or a manifest that does not
 * describe itself, is refused.
 */
export const V2_PUBLISHED_CURRENT_IDENTITY_DIGEST =
  '3e337a93e6613ef5ac1bdf63ef50c870231e847c69bed168c47393c2051c05c4';

/** The immutable copy of the published manifest of {@link V2_PUBLISHED_CURRENT_IDENTITY_DIGEST}. */
export const V2_PUBLISHED_CURRENT_IDENTITY_MANIFEST_PATH =
  'contracts/agent-driven-a.v2.source-manifest.3e337a93.json';

/** The SHA-256 of that immutable copy's bytes. */
export const V2_PUBLISHED_CURRENT_IDENTITY_MANIFEST_SHA256 =
  'd1de058c3ec585f8446717108f4a0678e19d160f7286c517b2ccf65ebb8882db';

/**
 * The published current identity, read from its immutable manifest and verified.
 *
 * The file's bytes are hashed first: a file that was edited is not the published
 * document and is refused before its contents are believed. Then the manifest is parsed
 * and its body is recomputed, so the entry exists only when the manifest describes
 * the identity it publishes.
 */
function publishedCurrentV2SourceIdentity(reader: V2SourceReader, path: string, bytesSha: string, expectedDigest: string): V2PublishedSourceIdentity {
  const text = reader.read(path);
  if (text === null) throw new Error('V2_PUBLISHED_CURRENT_IDENTITY_MANIFEST_ABSENT');
  if (sha256Hex(text) !== bytesSha) {
    throw new Error('V2_PUBLISHED_CURRENT_IDENTITY_MANIFEST_DRIFT');
  }
  const manifest = parseV2SourceManifest(text);
  if (manifest.identity_sha256 !== expectedDigest) {
    throw new Error('V2_PUBLISHED_CURRENT_IDENTITY_DRIFT');
  }
  const body: V2SourceManifestBody = {
    format: manifest.format,
    version: manifest.version,
    closure: manifest.closure,
    files: manifest.files,
  };
  if (v2SourceManifestBodyDigest(body) !== expectedDigest) {
    throw new Error('V2_PUBLISHED_CURRENT_IDENTITY_DRIFT');
  }
  return { digest: manifest.identity_sha256, manifest };
}

/**
 * The published manifest of the historical identity, rendered from the recorded members.
 *
 * It is rendered exactly the way the tool renders the current one, so the two are
 * comparable byte for byte: a reviewer can take the published file and this text and
 * see that they are the same document.
 */
function renderPublishedHistoricalManifest(): string {
  const body: V2SourceManifestBody = {
    format: V2_PUBLISHED_HISTORICAL_MANIFEST_FORMAT,
    version: V2_PUBLISHED_HISTORICAL_MANIFEST_VERSION,
    closure: {
      semantics: V2_PUBLISHED_HISTORICAL_CLOSURE_SEMANTICS,
      retained_superset_members: [...V2_PUBLISHED_HISTORICAL_RETAINED_SUPERSET_MEMBERS],
    },
    files: V2_PUBLISHED_HISTORICAL_MANIFEST_FILES.map(([path, role, sha256]) => ({ path, role, sha256 })),
  };
  const manifest: V2SourceManifest = { ...body, identity_sha256: v2SourceManifestBodyDigest(body) };
  return `${JSON.stringify(manifest, null, 2)}\n`;
}

let publishedHistoricalIdentities: readonly V2PublishedSourceIdentity[] | undefined;

/**
 * The published identities that are not the current pin.
 *
 * Each carries its own manifest, and the manifest is recomputed rather than trusted:
 * the entry exists only when the recorded manifest hashes to the digest it publishes,
 * and that digest is the one that was reviewed.
 */
export function publishedHistoricalV2SourceIdentities(
  reader: V2SourceReader = fileSystemV2SourceReader,
): readonly V2PublishedSourceIdentity[] {
  // The shipped reader is memoised; a caller that brings its own reader gets its own
  // answer, so a test may ask what the published set looks like when a file is absent.
  if (reader === fileSystemV2SourceReader && publishedHistoricalIdentities !== undefined) {
    return publishedHistoricalIdentities;
  }
  const manifest = parseV2SourceManifest(renderPublishedHistoricalManifest());
  if (manifest.identity_sha256 !== V2_PUBLISHED_HISTORICAL_IDENTITY_DIGEST) {
    throw new Error('V2_PUBLISHED_HISTORICAL_IDENTITY_DRIFT');
  }
  const identities: readonly V2PublishedSourceIdentity[] = [
    { digest: manifest.identity_sha256, manifest },
    publishedCurrentV2SourceIdentity(
      reader, V2_PUBLISHED_CURRENT_IDENTITY_MANIFEST_PATH,
      V2_PUBLISHED_CURRENT_IDENTITY_MANIFEST_SHA256, V2_PUBLISHED_CURRENT_IDENTITY_DIGEST,
    ),
    publishedCurrentV2SourceIdentity(
      reader, 'contracts/agent-driven-a.v2.source-manifest.ee6cd04f.json',
      'a812415d13feddd9383d0f06c67be13b49a0796ea35107d9beb30b939bae4300',
      'ee6cd04f4d2c06874a8e6937e81b60364a06abdb066b23a262fdea4f231b8dd9',
    ),
    publishedCurrentV2SourceIdentity(
      reader, 'contracts/agent-driven-a.v2.source-manifest.b3c65b43.json',
      'f1cca0c9baf4393571dfa6eab6f68c00e75f1731fc4b1b08e4d3e3dd981b2546',
      'b3c65b4364c8d547ce9e6be51e57bb133f0d0025bb0d532d79f826c30d85f160',
    ),
  ];
  if (reader === fileSystemV2SourceReader) publishedHistoricalIdentities = identities;
  return identities;
}

/**
 * Whether a digest names a PUBLISHED identity.
 *
 * Two kinds count. The current pin counts, because the current tree is verified against
 * it strictly - the bytes, the manifest and the pin have to agree, or nothing counts.
 * And a published historical identity counts, because a receipt written by that
 * implementation is evidence of that implementation, not of today's.
 *
 * An identity that is neither is not published here, so it is refused: an unregistered
 * digest in a receipt is not a stale implementation, it is an unknown one.
 *
 * What this does NOT do is decide whether a published identity is still acceptable for
 * a particular use. That is a policy question, and the policy is written down where the
 * receipt is read, not here.
 */
export function isPublishedV2SourceIdentity(digest: unknown): boolean {
  if (typeof digest !== 'string' || !/^[0-9a-f]{64}$/.test(digest)) return false;
  if (digest === V2_SOURCE_IDENTITY_DIGEST) return true;
  return publishedHistoricalV2SourceIdentities().some((entry) => entry.digest === digest);
}

/**
 * The one slot the normalisation replaces.
 *
 * It matches the declaration of {@link V2_SOURCE_IDENTITY_DIGEST} and nothing else:
 * the placeholder constant above is a different name, and the pattern requires a
 * sixty-four character lowercase hex literal, so a comment or a test string cannot
 * be mistaken for the slot.
 */
const IDENTITY_SLOT_PATTERN = /(V2_SOURCE_IDENTITY_DIGEST\s*=\s*')[0-9a-f]{64}(')/g;

/**
 * Replaces the digest slot with the fixed placeholder.
 *
 * This is the whole normalisation: exactly one byte range in exactly one declaration.
 * Everything else in the file - the covered set, the placeholder, the algorithm, the
 * comments - is hashed as it stands.
 */
export function normalizeV2ImplementationSource(text: string): string {
  return text.replace(
    IDENTITY_SLOT_PATTERN,
    (_match, head: string, tail: string) => `${head}${V2_SOURCE_IDENTITY_SLOT}${tail}`,
  );
}

/** A reader of repository-relative files; the seam the focused tests inject into. */
export interface V2SourceReader {
  /** The text of a repository-relative path, or null when it is not there. */
  read(relativePath: string): string | null;
}

/** The repository root, resolved from this module's own location. */
const REPOSITORY_ROOT = new URL('../../../', import.meta.url);

/**
 * Normalises an absolute filesystem path to one canonical spelling.
 *
 * A path can name the same file in several ways - `a/./b`, `a/b/../b`, `a//b` -
 * and the containment check below compares a path against the repository root.
 * Comparing the un-normalised spelling would let `/repo/./src/x.ts` look like it
 * is outside `/repo/src`, and a `..` would survive into the path the reader is
 * asked for.
 */
const normalizeAbsolutePath = (value: string): string => {
  const slashed = value.split('\\').join('/');
  const normalized = posix.normalize(slashed);
  if (normalized === '/') return normalized;
  return normalized.endsWith('/') ? normalized.slice(0, -1) : normalized;
};

/** The repository root as an absolute, normalised path. */
const REPOSITORY_ROOT_PATH = normalizeAbsolutePath(fileURLToPath(REPOSITORY_ROOT));

/**
 * The repository-relative path of an absolute path inside the repository.
 *
 * `null` means the path is not a file of this repository: it is outside the
 * root. That is not the same as "the file does not exist" - a path outside the
 * root is a file the runtime would load and the identity cannot cover, so the
 * caller has to refuse rather than drop it.
 */
const repositoryRelativePath = (absolutePath: string): string | null => {
  const normalized = normalizeAbsolutePath(absolutePath);
  if (normalized === REPOSITORY_ROOT_PATH) return null;
  const prefix = `${REPOSITORY_ROOT_PATH}/`;
  if (!normalized.startsWith(prefix)) return null;
  return normalized.slice(prefix.length);
};

/**
 * The reader that reads the shipped tree.
 *
 * The path is joined as a *path*, not as a URL. A URL would read a `#` in a file
 * name as the start of a fragment and a `?` as the start of a query, so a file
 * named `x#y.ts` would be read as `x` - a different file than the name says.
 * The containment check is here as well: a relative path that escapes the root
 * resolves to `null` instead of being read from outside the repository.
 */
export const fileSystemV2SourceReader: V2SourceReader = {
  read(relativePath: string): string | null {
    const absolute = posix.join(REPOSITORY_ROOT_PATH, relativePath);
    if (repositoryRelativePath(absolute) === null) return null;
    try {
      return readFileSync(absolute, 'utf8');
    } catch {
      return null;
    }
  },
};

/** One covered file and the digest of its bytes. */
export interface V2SourceFile {
  /** The repository-relative path. */
  readonly path: string;
  /** Whether the file is the versioned SQL or part of the control implementation. */
  readonly role: 'sql' | 'implementation';
  /** The SHA-256 of the file's bytes; the SQL is hashed exactly, the implementation
   *  is hashed after the digest slot has been replaced by the placeholder. */
  readonly sha256: string;
}

/** What the covered set is, published so a reviewer does not have to infer it. */
export interface V2SourceClosureFacts {
  /** The semantics of the covered set. */
  readonly semantics: string;
  /** The covered files the runtime import closure does not reach. */
  readonly retained_superset_members: readonly string[];
}

/** The hashed body of the manifest. */
export interface V2SourceManifestBody {
  readonly format: string;
  readonly version: number;
  readonly closure: V2SourceClosureFacts;
  readonly files: readonly V2SourceFile[];
}

/** The manifest as it is published on disk. */
export interface V2SourceManifest extends V2SourceManifestBody {
  /** The identity of the covered set, the digest of the canonical body. */
  readonly identity_sha256: string;
}

/** A computed identity. */
export interface V2SourceIdentity {
  /** The identity itself: the SHA-256 of the canonical manifest body. */
  readonly digest: string;
  /** The per-file digests. */
  readonly files: readonly V2SourceFile[];
  /** The hashed body. */
  readonly body: V2SourceManifestBody;
}

/**
 * The digest of a manifest body: the SHA-256 of its canonical JSON.
 *
 * It is the identity of the covered set, and it is the rule the published manifests and
 * the published identity set are both checked against. Spelling it out once means the
 * registry and the generator cannot disagree about what an identity is.
 */
export function v2SourceManifestBodyDigest(body: V2SourceManifestBody): string {
  return sha256Hex(canonicalJson(body));
}

/**
 * Computes the identity from the bytes on disk.
 *
 * The reader is a parameter so the focused tests can serve mutated bytes without
 * touching the shipped tree: a change in the implementation control flow or in the
 * SQL has to change the identity, and that is only provable if the bytes can be
 * varied.
 */
export function computeV2SourceIdentity(
  reader: V2SourceReader = fileSystemV2SourceReader,
): V2SourceIdentity {
  const covered: { path: string; role: 'sql' | 'implementation' }[] = [
    { path: V2_SOURCE_SQL_PATH, role: 'sql' },
    ...V2_SOURCE_IMPLEMENTATION_PATHS.map((path) => ({ path, role: 'implementation' as const })),
  ];
  const files = covered.map((entry) => {
    const text = reader.read(entry.path);
    if (text === null) throw new Error(`V2_SOURCE_ABSENT:${entry.path}`);
    const hashed = entry.role === 'implementation' ? normalizeV2ImplementationSource(text) : text;
    return { path: entry.path, role: entry.role, sha256: sha256Hex(hashed) };
  });
  const body: V2SourceManifestBody = {
    format: V2_SOURCE_MANIFEST_FORMAT,
    version: V2_SOURCE_MANIFEST_VERSION,
    closure: {
      semantics: V2_SOURCE_CLOSURE_SEMANTICS,
      retained_superset_members: [...V2_SOURCE_RETAINED_SUPERSET_MEMBERS],
    },
    files,
  };
  return { digest: v2SourceManifestBodyDigest(body), files, body };
}

/** Parses the published manifest and refuses anything that is not the expected shape. */
export function parseV2SourceManifest(text: string): V2SourceManifest {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error('V2_SOURCE_MANIFEST_UNREADABLE');
  }
  if (typeof parsed !== 'object' || parsed === null) throw new Error('V2_SOURCE_MANIFEST_SHAPE');
  const record = parsed as Record<string, unknown>;
  if (record.format !== V2_SOURCE_MANIFEST_FORMAT) throw new Error('V2_SOURCE_MANIFEST_FORMAT');
  if (record.version !== V2_SOURCE_MANIFEST_VERSION) throw new Error('V2_SOURCE_MANIFEST_VERSION');
  const closure = record.closure;
  if (typeof closure !== 'object' || closure === null) throw new Error('V2_SOURCE_MANIFEST_CLOSURE');
  const closureRecord = closure as Record<string, unknown>;
  if (closureRecord.semantics !== V2_SOURCE_CLOSURE_SEMANTICS) {
    throw new Error('V2_SOURCE_MANIFEST_CLOSURE');
  }
  if (!Array.isArray(closureRecord.retained_superset_members)) {
    throw new Error('V2_SOURCE_MANIFEST_CLOSURE');
  }
  const retainedSupersetMembers = closureRecord.retained_superset_members.map((entry) => {
    if (typeof entry !== 'string' || entry === '') throw new Error('V2_SOURCE_MANIFEST_CLOSURE');
    return entry;
  });
  if (!Array.isArray(record.files)) throw new Error('V2_SOURCE_MANIFEST_FILES');
  const files: V2SourceFile[] = record.files.map((entry) => {
    if (typeof entry !== 'object' || entry === null) throw new Error('V2_SOURCE_MANIFEST_FILES');
    const file = entry as Record<string, unknown>;
    if (typeof file.path !== 'string' || file.path === '') throw new Error('V2_SOURCE_MANIFEST_FILES');
    if (file.role !== 'sql' && file.role !== 'implementation') {
      throw new Error('V2_SOURCE_MANIFEST_FILES');
    }
    if (typeof file.sha256 !== 'string' || !/^[0-9a-f]{64}$/.test(file.sha256)) {
      throw new Error('V2_SOURCE_MANIFEST_FILES');
    }
    return { path: file.path, role: file.role, sha256: file.sha256 };
  });
  if (typeof record.identity_sha256 !== 'string' || !/^[0-9a-f]{64}$/.test(record.identity_sha256)) {
    throw new Error('V2_SOURCE_MANIFEST_IDENTITY');
  }
  return {
    format: V2_SOURCE_MANIFEST_FORMAT,
    version: V2_SOURCE_MANIFEST_VERSION,
    closure: {
      semantics: V2_SOURCE_CLOSURE_SEMANTICS,
      retained_superset_members: retainedSupersetMembers,
    },
    files,
    identity_sha256: record.identity_sha256,
  };
}

/**
 * Verifies the identity against the pin and the published manifest.
 *
 * Four things have to agree: the bytes on disk, the manifest that names them, the
 * manifest's statement of what the covered set is, and the pin that freezes them. A
 * disagreement is a drift, and a drift is refused - there is no path in which a
 * changed implementation or a changed SQL keeps a valid receipt.
 *
 * The closure metadata is compared as well as the file list. Without that comparison
 * a manifest could name a different set of retained superset members while keeping
 * the file list and the identity digest untouched, and the runtime verifier would
 * accept a manifest that does not describe what the identity covers.
 */
export function verifyV2SourceIdentity(
  reader: V2SourceReader = fileSystemV2SourceReader,
  expected: string = V2_SOURCE_IDENTITY_DIGEST,
): V2SourceIdentity {
  const identity = computeV2SourceIdentity(reader);
  if (identity.digest !== expected) {
    throw new Error(`V2_SOURCE_IDENTITY_DRIFT:${identity.digest}`);
  }
  const manifestText = reader.read(V2_SOURCE_MANIFEST_PATH);
  if (manifestText === null) throw new Error('V2_SOURCE_MANIFEST_ABSENT');
  const manifest = parseV2SourceManifest(manifestText);
  if (canonicalJson(manifest.files) !== canonicalJson(identity.files)) {
    throw new Error('V2_SOURCE_MANIFEST_DRIFT');
  }
  if (canonicalJson(manifest.closure) !== canonicalJson(identity.body.closure)) {
    throw new Error('V2_SOURCE_MANIFEST_CLOSURE_DRIFT');
  }
  if (manifest.identity_sha256 !== identity.digest) {
    throw new Error('V2_SOURCE_MANIFEST_IDENTITY_DRIFT');
  }
  return identity;
}

/** The digest of the exact SQL bytes the identity covers. */
export function v2SourceSqlDigest(identity: V2SourceIdentity): string {
  const sql = identity.files.find((file) => file.role === 'sql');
  if (!sql) throw new Error('V2_SOURCE_SQL_ABSENT');
  return sql.sha256;
}

// --------------------------------------------------------------------------- //
// The dependency closure
// --------------------------------------------------------------------------- //

/** One local import edge of a module. */
export interface V2SourceImportEdge {
  /** The import specifier as it is written. */
  readonly specifier: string;
  /**
   * Whether the edge is erased at runtime.
   *
   * TypeScript erases `import type` statements and type-only import specifiers, so a
   * type-only edge loads nothing. It is still an edge of the *source*, which is why
   * the scanner reports it separately instead of dropping it.
   */
  readonly typeOnly: boolean;
}

/**
 * The TypeScript compiler API, loaded on demand.
 *
 * The scanner needs the compiler's own parser, and the compiler is a build-time
 * dependency: the shipped Host starts through `tsx src/host/start.ts` and never reads
 * an import edge, so it never needs the compiler at all. Loading it lazily keeps the
 * runtime path free of it - the module that computes the closure is only used by the
 * build gate and by the focused tests.
 *
 * The load is synchronous on purpose: the scanner is called from synchronous code,
 * and an async scanner would turn every caller into a promise for no gain. The
 * compiler is a CommonJS module, so `createRequire` reaches it directly.
 */
const requireFromHere = createRequire(import.meta.url);
let typescriptApi: typeof ts | null = null;
const loadTypeScriptApi = (): typeof ts => {
  if (typescriptApi === null) {
    let loaded: unknown;
    try {
      loaded = requireFromHere('typescript');
    } catch {
      throw new Error('V2_SOURCE_IMPORT_TYPESCRIPT_ABSENT');
    }
    typescriptApi = loaded as typeof ts;
  }
  return typescriptApi;
};

/**
 * The script kind of a repository file, so the parser reads it the way the toolchain
 * does: a `.tsx` file may contain JSX, a `.mjs` file is JavaScript, and a `.json`
 * file is JSON. A file that is none of those is read as TypeScript.
 */
const scriptKindFor = (api: typeof ts, filePath: string): ts.ScriptKind => {
  if (filePath.endsWith('.tsx')) return api.ScriptKind.TSX;
  if (filePath.endsWith('.ts')) return api.ScriptKind.TS;
  if (filePath.endsWith('.json')) return api.ScriptKind.JSON;
  if (filePath.endsWith('.js') || filePath.endsWith('.mjs') || filePath.endsWith('.cjs')) {
    return api.ScriptKind.JS;
  }
  return api.ScriptKind.TS;
};

/**
 * The local import edges of a module, read from the TypeScript syntax tree.
 *
 * The scanner used to read the text with regular expressions, and it failed in a way
 * that mattered: a block-comment delimiter inside a string literal - `const opener =
 * "/*"; import "./target.js";` - opened a "comment" that ran past the import
 * statement, and the import disappeared from the dependency set. The compiler's own
 * parser has no such failure mode: a string literal is a string literal, and a
 * comment is a comment, whichever one comes first in the text.
 *
 * The edges it reads are the ones the runtime can actually load:
 *
 *   - the value imports (`import { x } from './x.js'`);
 *   - the side-effect imports (`import './x.js'`), which run the module;
 *   - the re-exports (`export { x } from './x.js'`, `export * from './x.js'`), which
 *     load the module too;
 *   - the literal dynamic imports (`import('./x.js')`), which load it when reached;
 *   - the type-only edges, which TypeScript erases and which the runtime therefore
 *     never loads.
 *
 * A type-only edge is an edge whose bindings are all types: `import type { A } from
 * './a.js'` and `import { type A } from './a.js'` are erased, while `import { type A, B
 * } from './a.js'` is not, because `B` is a value. A default or a namespace binding is
 * a value by definition.
 *
 * It errs towards calling an edge a value edge, because that is the safe direction:
 * an edge that is really type-only adds a file to the covered set, which can only
 * make the pin stale when it did not have to, while calling a value edge type-only
 * would drop a file the migration can load.
 *
 * The one exception is the dynamic import in a type position
 * (`import('./x.js').SomeType`): that is a type query, which TypeScript erases, so
 * the module behind it is never loaded and the edge is reported as type-only. The
 * runtime closure is then exact - the set of modules the runtime can really load -
 * rather than conservative.
 *
 * It also fails closed. A file the parser cannot read, and an import form the scanner
 * does not understand, are refused rather than guessed at: a dependency that is
 * silently missing is the one failure a pin cannot detect.
 */
export function localImportEdges(text: string, filePath = 'v2-source-module.ts'): V2SourceImportEdge[] {
  const api = loadTypeScriptApi();
  const sourceFile = api.createSourceFile(
    filePath,
    text,
    api.ScriptTarget.Latest,
    true,
    scriptKindFor(api, filePath),
  );
  const diagnostics =
    (sourceFile as unknown as { parseDiagnostics?: readonly ts.Diagnostic[] }).parseDiagnostics ?? [];
  if (diagnostics.length > 0) {
    const first = diagnostics[0]!;
    throw new Error(
      `V2_SOURCE_IMPORT_PARSE:${filePath}:${api.flattenDiagnosticMessageText(first.messageText, ' ')}`,
    );
  }
  const edges: V2SourceImportEdge[] = [];
  function unsupported(form: string): never {
    throw new Error(`V2_SOURCE_IMPORT_UNSUPPORTED:${filePath}:${form}`);
  }
  const walk = (node: ts.Node): void => {
    if (api.isImportDeclaration(node)) {
      // A static module specifier must be a string literal. TypeScript's
      // `isStringLiteralLike` also accepts a no-substitution template literal,
      // but static ESM does not: `import x from `./x.js`` is a syntax error, so
      // accepting it here would name an edge the runtime cannot load.
      if (!api.isStringLiteral(node.moduleSpecifier)) unsupported('import-specifier');
      const specifier = node.moduleSpecifier.text;
      const clause = node.importClause;
      // No clause at all is a side-effect import: it runs the module.
      if (!clause) {
        edges.push({ specifier, typeOnly: false });
        return;
      }
      if (clause.isTypeOnly) {
        edges.push({ specifier, typeOnly: true });
        return;
      }
      const named = clause.namedBindings;
      const typeOnly =
        clause.name === undefined &&
        named !== undefined &&
        api.isNamedImports(named) &&
        named.elements.length > 0 &&
        named.elements.every((element) => element.isTypeOnly);
      edges.push({ specifier, typeOnly });
      return;
    }
    if (api.isExportDeclaration(node)) {
      // A local export names no module and is not an edge.
      if (!node.moduleSpecifier) return;
      if (!api.isStringLiteral(node.moduleSpecifier)) unsupported('export-specifier');
      const specifier = node.moduleSpecifier.text;
      const clause = node.exportClause;
      const typeOnly =
        node.isTypeOnly ||
        (clause !== undefined &&
          api.isNamedExports(clause) &&
          clause.elements.length > 0 &&
          clause.elements.every((element) => element.isTypeOnly));
      edges.push({ specifier, typeOnly });
      return;
    }
    // `import x = require('./x.js')` and `export = x` are TypeScript-only forms that
    // the ESM runtime does not have. The scanner refuses them rather than pretend
    // the module is not loaded. `export default x` is ordinary JavaScript, and it is
    // allowed: the runtime loads it like any other export.
    if (api.isImportEqualsDeclaration(node)) unsupported('import-equals');
    if (api.isExportAssignment(node) && node.isExportEquals) unsupported('export-assignment');
    if (api.isCallExpression(node)) {
      if (node.expression.kind === api.SyntaxKind.ImportKeyword) {
        const argument = node.arguments[0];
        if (argument === undefined) unsupported('dynamic-import');
        if (!api.isStringLiteralLike(argument)) unsupported('dynamic-import');
        edges.push({ specifier: argument.text, typeOnly: false });
        // The arguments after the specifier are the import options (the import
        // attributes). They are ordinary expressions, so they can carry an
        // executable nested import - a loader that runs when the call is made,
        // before the outer import is even resolved. The scanner walks them
        // instead of skipping them: a nested load that is not recorded is a
        // dependency the pin cannot see. What it cannot read it refuses.
        for (const option of node.arguments.slice(1)) walk(option);
        return;
      }
      // A bare `require(...)` is a load the scanner cannot resolve to a local file.
      if (api.isIdentifier(node.expression) && node.expression.text === 'require') {
        unsupported('require-call');
      }
    }
    if (api.isImportTypeNode(node)) {
      // A dynamic import in a type position is a type query, not a load: TypeScript
      // erases it, so the module behind it is never loaded at runtime. It is
      // therefore a type-only edge, and the runtime closure stays exact.
      const literal =
        api.isLiteralTypeNode(node.argument) && api.isStringLiteral(node.argument.literal)
          ? node.argument.literal.text
          : null;
      if (literal === null) unsupported('dynamic-import-type');
      edges.push({ specifier: literal, typeOnly: true });
      return;
    }
    api.forEachChild(node, walk);
  };
  walk(sourceFile);
  return edges;
}

/**
 * The local imports of a module that the runtime can load.
 *
 * Type-only imports are erased at runtime, so they are not dependencies of the
 * behaviour; a package or a platform module is not a local dependency either. What is
 * left is the set of local modules the file actually executes - the value imports,
 * the side-effect imports (which run the module when it is imported), the literal
 * dynamic imports (which run it when they are reached) and the re-exports (which load
 * it as well).
 */
export function localRuntimeImports(text: string, filePath?: string): string[] {
  return localImportEdges(text, filePath)
    .filter((edge) => !edge.typeOnly)
    .map((edge) => edge.specifier);
}

/** What a specifier turned out to name. */
export type V2SpecifierTarget =
  /** A file of this repository: the closure has to cover it. */
  | { readonly kind: 'local'; readonly path: string }
  /** Something the runtime loads from outside this repository: not a local dependency. */
  | { readonly kind: 'external' };

/**
 * The extensions the Host's loader substitutes for the extension of a request.
 *
 * These are the substitutions the loader tries when it resolves a relative
 * specifier or a `file:` URL: `./x.js` is `./x.ts` in this repository, and that
 * is how the repository imports its own sources. The table is the loader's
 * table, in the loader's order, because the closure has to name the file the
 * runtime loads - a different order names a different file, and a file the
 * runtime loads but the pin does not cover is a gap no later check can see.
 *
 * The order was read from the runtime, not re-derived: the loader was asked
 * which of several existing candidates it picks, and each candidate was then
 * deleted and the question asked again. A request that ends in ".js" is tried
 * as ".ts", ".tsx", ".js" and ".jsx"; a request that ends in ".jsx" is tried as
 * ".tsx", ".ts", ".jsx" and ".js"; a request that ends in ".mjs" is tried as
 * ".mts" and ".mjs"; a request that ends in ".cjs" is tried as ".cts" and
 * ".cjs".
 *
 * The substitution happens for a relative request and for a `file:` URL. It
 * does not happen for an absolute path: the loader reads "./x.js" as "x.ts" but
 * reads "/absolute/x.js" as "x.js".
 *
 * The table does not depend on the kind of the importer. A JavaScript importer
 * reaches the substituted file too - it only reaches it *later*: the request as
 * it is written comes first, the substituted file is the fallback.
 */
const HOST_EXTENSION_SUBSTITUTIONS: Readonly<Record<string, readonly string[]>> = {
  '.js': ['.ts', '.tsx', '.js', '.jsx'],
  '.jsx': ['.tsx', '.ts', '.jsx', '.js'],
  '.mjs': ['.mts', '.mjs'],
  '.cjs': ['.cts', '.cjs'],
};

/**
 * The extensions the loader appends to a request that names no file.
 *
 * A request without an extension is tried with each of these appended, in this
 * order: ".ts", ".tsx", ".jsx", ".js" and ".json". The ".json" is last: the
 * loader reaches a JSON file through this list only when nothing else is
 * there, and it reaches it before the request as it is written - a directory
 * that holds an extensionless file and a ".json" file loads the ".json" one.
 *
 * The list is appended to every request that names no file, whatever the
 * importer is. A JavaScript importer reaches a TypeScript file through it just
 * as a TypeScript importer does - the difference between the two kinds of
 * importer is *when* the list is tried, not whether it is.
 *
 * The list is appended to a relative specifier and to a `file:` URL even when
 * the request carries an extension the loader does not map: "./x.json" is tried
 * as "./x.json.ts" before it is tried as "./x.json". An absolute path is not
 * treated that way - only a path that names no extension at all is tried with
 * the list.
 */
const HOST_IMPLICIT_EXTENSIONS_FILE: readonly string[] = ['.ts', '.tsx', '.jsx', '.js', '.json'];

/**
 * The extensions the loader tries inside a directory.
 *
 * A request that names a directory is resolved by an index file inside it:
 * "index.ts", "index.tsx", "index.jsx", "index.js" and "index.json", in that
 * order. The list is the same for every importer, and a "main" entry in the
 * directory's package.json is not consulted - the loader goes straight to the
 * index files.
 */
const HOST_INDEX_EXTENSIONS: readonly string[] = ['.ts', '.tsx', '.jsx', '.js', '.json'];

/**
 * The importer extensions the loader treats as TypeScript.
 *
 * The extension translation only happens when the importer is one of these: a
 * JavaScript importer resolves `./x.js` as `./x.js`, even when a `./x.ts` sits
 * next to it. That difference is not academic - it decides which file the Host
 * loads, so the scanner has to make the same decision.
 */
const HOST_TYPESCRIPT_EXTENSIONS: readonly string[] = ['.ts', '.tsx', '.mts', '.cts'];

/**
 * The request the loader sees: the specifier without its query.
 *
 * The loader splits the specifier at the first `?` before it resolves anything,
 * so the query names no file and cannot change which file is loaded - not even
 * which extension the loader substitutes, because the split happens first.
 */
const hostRequest = (specifier: string): string => {
  const cut = specifier.indexOf('?');
  return cut === -1 ? specifier : specifier.slice(0, cut);
};

/** Whether a path is relative the way the loader reads "relative". */
const isHostRelativePath = (value: string): boolean =>
  value[0] === '.' && (value[1] === '/' || value[1] === '.' || value[2] === '/');

/** Whether the loader treats the importer as a TypeScript file. */
const isTypeScriptParent = (importerPath: string): boolean =>
  HOST_TYPESCRIPT_EXTENSIONS.includes(posix.extname(importerPath));

/**
 * The kind of importer the loader applies its rules to.
 *
 * The two kinds are not interchangeable, and the difference decides which file
 * the Host loads. A TypeScript importer reaches the substituted file first -
 * "./x.js" is "./x.ts" even when a "./x.js" sits next to it - while a JavaScript
 * importer reaches the request as it is written first, and only falls back to
 * the substituted file when that file is not there. A JavaScript importer also
 * reaches the directory index before the substituted files, and a TypeScript
 * importer reaches it after them.
 *
 * Both facts were read from the runtime: the loader was asked which of several
 * existing candidates it picks, each candidate was then deleted, and the
 * question was asked again.
 */
type HostImporterKind = 'typescript' | 'javascript';

/**
 * The way the loader reads the extension of a request.
 *
 * The three ways are the three shapes the loader reads differently, and the
 * difference decides which file it loads:
 *
 *   - `relative` is a relative specifier and a `file:` URL: the extension of
 *     the request is substituted by the loader's table when the table maps it,
 *     and the implicit list is appended to the request when it does not;
 *   - `absolute` is an absolute path: the extension is neither substituted nor
 *     appended - only a request that names no extension at all is tried with
 *     the implicit list;
 *   - `fragment` is a request that carries a "#": the loader appends to the
 *     *request*, and the "#" swallows what is appended, so the file the loader
 *     loads is the path the request names and nothing else.
 */
type HostRequestMode = 'relative' | 'absolute' | 'fragment';

/** The URL of a repository-relative file. */
const importerUrl = (importerPath: string): URL =>
  pathToFileURL(posix.join(REPOSITORY_ROOT_PATH, importerPath));

/** The absolute path a request resolves to, or null when it resolves to nothing. */
const resolveHostPath = (request: string, base: URL): string | null => {
  let url: URL;
  try {
    url = new URL(request, base);
  } catch {
    return null;
  }
  if (url.protocol !== 'file:') return null;
  try {
    return fileURLToPath(url);
  } catch {
    return null;
  }
};

/**
 * The candidate paths the loader tries for one request, in the loader's order.
 *
 * The candidates are built from the *encoded* pathname of the request URL, and
 * every one of them is turned into a path exactly once, at the end. That is
 * the whole point of the encoding: a file whose name contains a "#" is spelled
 * "%23" in the URL, and the "#" is a character of the name, not a fragment
 * boundary. A scanner that decoded the path first and then built the next
 * candidate out of the decoded text would read the "#" as a fragment boundary
 * and would look for a file that is not the one the loader loads.
 *
 * Three groups of candidates exist:
 *
 *   - the substituted files, the ones the loader tries when the request names
 *     an extension it maps (".js" to ".ts", ".tsx", ".js" and ".jsx"), or the
 *     implicit files, the ones it tries when the request names no file at all
 *     (the request with ".ts", ".tsx", ".jsx" and ".js" appended);
 *   - the request itself;
 *   - the index files inside the directory the request names.
 *
 * Their order depends on the kind of the importer, and the order is the rule:
 * a TypeScript importer tries the substituted files first and the index last,
 * while a JavaScript importer tries the request first, the index next and the
 * substituted files last.
 *
 * The index candidates are built from the encoded pathname as well, and the
 * extension is appended to the *encoded* text - the loader appends it to the
 * URL, and a URL that carries a fragment would carry the extension inside the
 * fragment. A request that carries a literal "#" is therefore read in the
 * `fragment` mode, where nothing at all is appended to the path: the file the
 * loader loads is the path the request names.
 *
 * The rule the loader uses for the extension is the rule of the *request*, not
 * of the file the request names:
 *
 *   - the loader knows four extensions - ".js", ".jsx", ".mjs" and ".cjs" - and
 *     for those it replaces the extension of the request by each of the
 *     candidates of the table;
 *   - for every other extension - and for a request that names no extension at
 *     all - the loader *appends* the implicit list to the request, so "./x.json"
 *     is tried as "./x.json.ts" before it is tried as "./x.json" itself.
 */
const hostCandidatePathnames = (
  pathname: string,
  kind: HostImporterKind,
  mode: HostRequestMode,
): string[] => {
  const extension = posix.extname(pathname);
  const stem = extension === '' ? pathname : pathname.slice(0, pathname.length - extension.length);
  // A request that ends with a slash names a directory: the loader looks for an
  // index file inside it and never tries the request itself as a file.
  const directory = pathname.endsWith('/');
  const indexPath = `${directory ? pathname : `${pathname}/`}index`;
  const index = HOST_INDEX_EXTENSIONS.map((candidate) => `${indexPath}${candidate}`);
  if (mode === 'fragment') return [pathname];
  const substitutions = HOST_EXTENSION_SUBSTITUTIONS[extension];
  const files =
    mode === 'absolute'
      ? extension === ''
        ? HOST_IMPLICIT_EXTENSIONS_FILE.map((candidate) => `${pathname}${candidate}`)
        : []
      : substitutions !== undefined
        ? substitutions.map((candidate) => `${stem}${candidate}`)
        : HOST_IMPLICIT_EXTENSIONS_FILE.map((candidate) => `${pathname}${candidate}`);
  if (directory) return index;
  return kind === 'typescript'
    ? [...files, pathname, ...index]
    : [pathname, ...index, ...files];
};

/**
 * Resolves a request to the file of this repository the Host would load.
 *
 * Every candidate is resolved to an absolute path first, and the containment
 * check is made on that normalised path. A candidate that names a file outside
 * the repository is refused: the runtime would load it, and the identity cannot
 * cover it. It is not called external - "external" means "the runtime loads it
 * from node_modules", and a file of the filesystem is not that.
 *
 * The candidates are the ones the loader tries, in the loader's order, and the
 * first one that is a file of this repository is the file the Host loads.
 */
const resolveHostTarget = (
  importerPath: string,
  request: string,
  base: URL,
  reader: V2SourceReader,
  kind: HostImporterKind,
  mode: HostRequestMode,
): V2SpecifierTarget => {
  let url: URL;
  try {
    url = new URL(request, base);
  } catch {
    throw new Error(`V2_SOURCE_IMPORT_UNSUPPORTED:${importerPath}:malformed-request`);
  }
  if (url.protocol !== 'file:') {
    throw new Error(`V2_SOURCE_IMPORT_UNSUPPORTED:${importerPath}:non-file-url`);
  }
  for (const candidate of hostCandidatePathnames(url.pathname, kind, mode)) {
    const absolute = resolveHostPath(candidate, base);
    if (absolute === null) continue;
    const relative = repositoryRelativePath(absolute);
    if (relative === null) {
      throw new Error(`V2_SOURCE_OUTSIDE_ROOT:${importerPath}:${request}`);
    }
    if (reader.read(relative) !== null) return { kind: 'local', path: relative };
  }
  throw new Error(`V2_SOURCE_ABSENT:${importerPath}:${request}`);
};

/**
 * Resolves an import specifier to the file of this repository it names.
 *
 * The forms are the ones Node 22 accepts, and each of them is either a file of
 * this repository - which belongs to the closure - or something the runtime
 * loads from outside it, which does not. A form that cannot be placed is
 * refused instead of being dropped: a dependency that is dropped from the
 * closure is a dependency the pin cannot see.
 *
 * The resolution follows the Host, which runs the sources through `tsx`:
 *
 *   - a relative specifier names a file next to the importer, and the loader
 *     substitutes the extension of the request;
 *   - an absolute path and a `file:` URL name a file of this repository when
 *     they point into it, and are refused when they point out of it; the
 *     absolute path is not substituted, the `file:` URL is;
 *   - a request that names a directory is resolved by an index file inside it;
 *   - a request that carries a "#" names the file its path names, because the
 *     fragment swallows the extension the loader appends;
 *   - a bare specifier is a package the runtime loads from node_modules.
 *
 * The order the loader tries its candidates in depends on the kind of the
 * importer, and the scanner follows it exactly - see
 * {@link hostCandidatePathnames}. A candidate that the scanner cannot bind to a
 * single file is refused rather than guessed at.
 */
export function resolveLocalDependency(
  importerPath: string,
  specifier: string,
  reader: V2SourceReader = fileSystemV2SourceReader,
): V2SpecifierTarget {
  // A "#name" specifier is a package import. Node resolves it against the
  // "imports" map of the nearest package.json, and the map - and the package
  // scope that owns it, and the fact that no nearer scope appears later - are
  // inputs of the resolution that the identity does not pin. Until those
  // inputs are pinned and checked by the production verification, the only
  // sound answer is to refuse the form. The shipped closure contains no "#"
  // specifier, and the focused test proves it.
  if (specifier.startsWith('#')) {
    throw new Error(`V2_SOURCE_IMPORT_UNSUPPORTED:${importerPath}:package-import`);
  }
  // A "#" that is not the start of the specifier is a fragment boundary. The
  // loader appends the extension of the request to the *request*, so the "#"
  // swallows what is appended and the file the loader loads is the path the
  // request names - not a file with a substituted extension. The scanner reads
  // such a request in the `fragment` mode, where nothing is appended. The
  // *encoded* "#" is a different matter: it is a character of the file name,
  // and it is resolved exactly like any other name.
  if (specifier.startsWith('node:')) return { kind: 'external' };
  const base = importerUrl(importerPath);
  const request = hostRequest(specifier);
  const fragment = request.includes('#');
  const kind: HostImporterKind = isTypeScriptParent(importerPath) ? 'typescript' : 'javascript';
  if (/^[a-zA-Z]:[\\/]/.test(specifier)) {
    // A Windows absolute path. The loader resolves it as a file URL.
    const absolute = specifier.split('\\').join('/');
    const url = process.platform === 'win32' ? pathToFileURL(absolute).href : `file:///${absolute}`;
    return resolveHostTarget(
      importerPath,
      hostRequest(url),
      base,
      reader,
      kind,
      fragment ? 'fragment' : 'absolute',
    );
  }
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(specifier)) {
    // A URL. Only a `file:` URL can name a file of this repository; every other
    // scheme is loaded from outside it.
    if (!specifier.toLowerCase().startsWith('file:')) return { kind: 'external' };
    if (resolveHostPath(request, base) === null) {
      // A `file:` URL that cannot be turned into a path is a malformed local
      // form. It is refused, not called external: the runtime refuses it too,
      // and a local-looking form the scanner cannot place must not be reported
      // as something outside the repository.
      throw new Error(`V2_SOURCE_IMPORT_UNSUPPORTED:${importerPath}:malformed-file-url`);
    }
    // A `file:` URL is substituted like a relative request.
    return resolveHostTarget(
      importerPath,
      request,
      base,
      reader,
      kind,
      fragment ? 'fragment' : 'relative',
    );
  }
  if (specifier.startsWith('/')) {
    // An absolute path. The loader does not substitute its extension.
    return resolveHostTarget(
      importerPath,
      request,
      base,
      reader,
      kind,
      fragment ? 'fragment' : 'absolute',
    );
  }
  if (specifier === '.' || isHostRelativePath(specifier)) {
    // A relative specifier. The loader substitutes the extension.
    return resolveHostTarget(
      importerPath,
      request,
      base,
      reader,
      kind,
      fragment ? 'fragment' : 'relative',
    );
  }
  // A bare specifier: a package the runtime loads from node_modules.
  return { kind: 'external' };
}

/**
 * The runtime import closure of the v2 migration's control implementation.
 *
 * It is computed from the bytes on disk, from the three entry points, over the local
 * imports the runtime can load - so it is a fact about the tree, not a list somebody
 * wrote down. Type-only edges are not part of it: TypeScript erases them, so the
 * module behind such an edge is not loaded.
 */
export function v2SourceClosure(reader: V2SourceReader = fileSystemV2SourceReader): string[] {
  const seen = new Set<string>();
  const queue: string[] = [...V2_SOURCE_CLOSURE_ENTRIES];
  // The reader is consulted twice per file: once to place a specifier and once to
  // read it. The cache keeps the closure a single pass over the tree.
  const cache = new Map<string, string | null>();
  const read = (path: string): string | null => {
    const cached = cache.get(path);
    if (cached !== undefined) return cached;
    const text = reader.read(path);
    cache.set(path, text);
    return text;
  };
  const reading: V2SourceReader = { read };
  while (queue.length > 0) {
    const path = queue.shift()!;
    if (seen.has(path)) continue;
    const text = read(path);
    if (text === null) throw new Error(`V2_SOURCE_ABSENT:${path}`);
    seen.add(path);
    for (const specifier of localRuntimeImports(text, path)) {
      const target = resolveLocalDependency(path, specifier, reading);
      if (target.kind === 'external') continue;
      if (!seen.has(target.path)) queue.push(target.path);
    }
  }
  return [...seen].sort();
}

/**
 * The covered files that the runtime import closure does not reach.
 *
 * These are the members the covered set carries beyond the closure. They are the
 * named superset, and the build gate compares them with
 * {@link V2_SOURCE_RETAINED_SUPERSET_MEMBERS}: a covered file that is neither in the
 * closure nor in that list fails the build, so the difference between the covered set
 * and the closure can never widen unnoticed.
 */
export function retainedSupersetMembers(
  reader: V2SourceReader = fileSystemV2SourceReader,
): string[] {
  const closure = new Set(v2SourceClosure(reader));
  return V2_SOURCE_IMPLEMENTATION_PATHS.filter((path) => !closure.has(path));
}

/**
 * The local dependencies of the closure that the covered set does not cover.
 *
 * An empty result is the statement that the covered set contains the whole runtime
 * import closure. The build gate refuses to pass when this is not empty, so a new
 * import that reaches a module outside the set cannot slip into the migration without
 * the identity changing with it.
 */
export function uncoveredLocalDependencies(
  reader: V2SourceReader = fileSystemV2SourceReader,
): string[] {
  const covered = new Set<string>(V2_SOURCE_IMPLEMENTATION_PATHS);
  return v2SourceClosure(reader).filter((path) => !covered.has(path));
}

/**
 * The covered files that are neither in the runtime import closure nor named.
 *
 * The other half of the same statement: the covered set is not allowed to carry an
 * unnamed file the closure does not contain, so the published list cannot drift away
 * from the tree in the other direction either.
 */
export function extraCoveredDependencies(
  reader: V2SourceReader = fileSystemV2SourceReader,
): string[] {
  const allowed = new Set<string>([
    ...v2SourceClosure(reader),
    ...V2_SOURCE_RETAINED_SUPERSET_MEMBERS,
  ]);
  return V2_SOURCE_IMPLEMENTATION_PATHS.filter((path) => !allowed.has(path));
}

/** The rendered manifest, in the form the tool writes and the reviewer reads. */
export function renderV2SourceManifest(identity: V2SourceIdentity): string {
  const manifest: V2SourceManifest = { ...identity.body, identity_sha256: identity.digest };
  return `${JSON.stringify(manifest, null, 2)}\n`;
}

/**
 * Replaces the digest slot in the identity module with a digest.
 *
 * The tool uses it to write the pin; the pattern is the same one the normalisation
 * uses, so the two can never disagree about where the slot is.
 */
export function replaceV2IdentitySlot(source: string, digest: string): string {
  if (!/^[0-9a-f]{64}$/.test(digest)) throw new Error('V2_SOURCE_IDENTITY_NOT_HEX');
  let replaced = 0;
  const text = source.replace(IDENTITY_SLOT_PATTERN, (_match, head: string, tail: string) => {
    replaced += 1;
    return `${head}${digest}${tail}`;
  });
  if (replaced !== 1) throw new Error(`V2_SOURCE_IDENTITY_SLOT:${replaced}`);
  return text;
}
