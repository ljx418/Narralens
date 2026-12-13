/**
 * NL-011 · the identity of the classic materialization fix — ONE authority.
 *
 * The preparation and the driver both need to say what the two files of the classic
 * materialization fix must look like in the copy the round runs in. When they each
 * carried their own copy of that answer, they drifted apart and the round was refused
 * for a reason that had nothing to do with the round. So the answer lives here, once,
 * and both of them import it.
 *
 * TWO digests, and the difference between them matters:
 *
 *   - `current` is the EXPECTATION. It is the reviewed identity of the two files: the
 *     bytes that an external review pinned and passed
 *     (`docs/execution/nl-014-consolidated-acceptance/NL011_TOOL_PROVENANCE_INTEGRATION_R4/
 *     source-sha256.txt`, review result PASS, bounded to those files). The expectation is
 *     never taken from the tree and never from a sheet: a tree that carries it is
 *     accepted, and a sheet that merely claims it is compared against this constant, so
 *     a sheet can never agree with itself.
 *
 *   - `historical` is the RECORD. It is what round E froze. It is kept because it is
 *     history and because saying "STALE" is more useful than saying "different": a copy
 *     that still carries it is a tree from before the reviewed repair, and the round
 *     should be told that rather than left to guess.
 *
 * The comparison identity is unchanged by the repair and its digest is the same in both
 * records; that is a fact, not an accident, and it is asserted in the tests.
 */

/** The reviewed identity of the two files of the classic materialization fix. */
export const MATERIALIZE_FIX_CURRENT = {
  "src/host/materialize/comparison-identity.ts":
    "87e277d1d7699e15fdfa6b622dac581b66c35326bf1d182057f03b3b31767775",
  "src/host/materialize/materialize-service.ts":
    "4b31ed0ae5a729a9bba8f6f47db77dff567ab2a5106c2c2b3962b4c04a440248",
} as const;

/** What round E froze. A RECORD, not the expectation. */
export const MATERIALIZE_FIX_HISTORICAL = {
  "src/host/materialize/comparison-identity.ts":
    "87e277d1d7699e15fdfa6b622dac581b66c35326bf1d182057f03b3b31767775",
  "src/host/materialize/materialize-service.ts":
    "239912b8e7472cc4b0f7955ca1600961d18d97ffaa55068850c757c2b858729a",
} as const;

/** The two paths, relative to the copied tree the round runs in. */
export const MATERIALIZE_FIX_PATHS = Object.keys(MATERIALIZE_FIX_CURRENT) as readonly (keyof typeof MATERIALIZE_FIX_CURRENT)[];

/** What the tree holds, said in one word. */
export type MaterializeFixState =
  /** The bytes are the reviewed ones. */
  | "CURRENT"
  /** The bytes are the ones round E froze: a tree from before the reviewed repair. */
  | "STALE"
  /** The bytes are neither: something else is there. */
  | "TAMPERED"
  /** The file is not there at all. */
  | "MISSING";

/**
 * The state of one observed digest against the reviewed expectation.
 *
 * `null` means "there was no observation" (the file was not read) — that is MISSING,
 * and it is not the same as "the file holds different bytes".
 */
export function classifyMaterializeFixDigest(relativePath: string, observed: string | null): MaterializeFixState {
  const current = MATERIALIZE_FIX_CURRENT[relativePath as keyof typeof MATERIALIZE_FIX_CURRENT];
  const historical = MATERIALIZE_FIX_HISTORICAL[relativePath as keyof typeof MATERIALIZE_FIX_HISTORICAL];
  if (observed === null || observed === undefined || observed === "") return "MISSING";
  if (observed === current) return "CURRENT";
  if (observed === historical) return "STALE";
  return "TAMPERED";
}

/** A sentence a reader of the evidence can act on. */
export function describeMaterializeFixState(relativePath: string, observed: string | null): string {
  const state = classifyMaterializeFixDigest(relativePath, observed);
  const short = observed === null || observed === undefined ? "none" : observed.slice(0, 12);
  switch (state) {
    case "CURRENT": return `${relativePath} ${short} is the reviewed current identity`;
    case "STALE": return `${relativePath} ${short} is the recorded historical identity (round E bytes) — STALE, not the reviewed one`;
    case "MISSING": return `${relativePath} was not observed at all`;
    default: return `${relativePath} ${short} is neither the reviewed current identity nor the recorded historical one — TAMPERED`;
  }
}
