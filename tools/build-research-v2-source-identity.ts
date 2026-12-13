/**
 * The build gate of the NL-010 v2 migration source identity.
 *
 * The identity the receipt names covers the complete v2 control implementation plus
 * the exact bytes of the versioned SQL. This tool is what keeps that identity and the
 * tree in agreement:
 *
 *   - without `--check` it recomputes the identity and writes the versioned manifest
 *     and the pinned digest into the identity module;
 *   - with `--check` it recomputes the identity and refuses to pass when the manifest
 *     or the pin is stale.
 *
 * The `--check` mode is wired into `pnpm build`, so the shipped code path cannot be
 * packaged with an identity that no longer describes it. The Host itself runs from
 * the TypeScript sources (`tsx src/host/start.ts`), so the bytes this tool hashes are
 * the bytes that execute.
 *
 * The regeneration is a fixed point: the pin lives inside one of the hashed files, but
 * the normalisation replaces exactly that slot with a placeholder before hashing, so
 * writing a new pin does not change the identity it pins.
 */

import { readFileSync, writeFileSync } from 'node:fs';
import { canonicalJson } from '../src/host/creative/digest.js';
import {
  computeV2SourceIdentity,
  extraCoveredDependencies,
  fileSystemV2SourceReader,
  renderV2SourceManifest,
  replaceV2IdentitySlot,
  retainedSupersetMembers,
  uncoveredLocalDependencies,
  V2_SOURCE_MANIFEST_PATH,
  V2_SOURCE_RETAINED_SUPERSET_MEMBERS,
} from '../src/host/agent-driven/research-template-v2-identity.js';

/** The repository root, resolved from this tool's own location. */
const REPOSITORY_ROOT = new URL('../', import.meta.url);
/** The module that carries the pinned identity. */
const IDENTITY_MODULE_PATH = 'src/host/agent-driven/research-template-v2-identity.ts';

const identity = computeV2SourceIdentity(fileSystemV2SourceReader);
// The covered set has to contain the whole runtime import closure of the v2
// migration, in both directions: a local module the closure reaches and the identity
// does not cover would change the migration without changing the identity, and a
// covered file the closure no longer reaches would keep the identity pinned to bytes
// that are no longer on the path.
const uncovered = uncoveredLocalDependencies(fileSystemV2SourceReader);
if (uncovered.length > 0) {
  throw new Error('UNCOVERED_RESEARCH_V2_DEPENDENCY:' + uncovered.join(','));
}
const extra = extraCoveredDependencies(fileSystemV2SourceReader);
if (extra.length > 0) {
  throw new Error('EXTRA_RESEARCH_V2_DEPENDENCY:' + extra.join(','));
}
// The covered set may be larger than the closure, but only by the members the
// identity module names: an unnamed extra would be a file nobody has justified.
const retained = retainedSupersetMembers(fileSystemV2SourceReader);
const published = [...V2_SOURCE_RETAINED_SUPERSET_MEMBERS];
if (canonicalJson(retained) !== canonicalJson(published)) {
  throw new Error('RETAINED_SUPERSET_DRIFT:' + retained.join(',') + '!=' + published.join(','));
}
const outputs: Record<string, string> = {
  [V2_SOURCE_MANIFEST_PATH]: renderV2SourceManifest(identity),
  [IDENTITY_MODULE_PATH]: replaceV2IdentitySlot(
    readFileSync(new URL(IDENTITY_MODULE_PATH, REPOSITORY_ROOT), 'utf8'),
    identity.digest,
  ),
};

const check = process.argv.includes('--check');
for (const [path, bytes] of Object.entries(outputs)) {
  const target = new URL(path, REPOSITORY_ROOT);
  if (check) {
    if (readFileSync(target, 'utf8') !== bytes) {
      throw new Error('STALE_RESEARCH_V2_SOURCE_IDENTITY:' + path);
    }
  } else {
    writeFileSync(target, bytes);
  }
}

console.log(
  `${check ? 'Verified' : 'Generated'} the research-v2 source identity ${identity.digest} over ${identity.files.length} covered files`,
);
