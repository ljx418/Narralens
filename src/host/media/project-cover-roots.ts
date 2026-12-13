import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';

/**
 * THE COVER ROOTS (NL-010 封面 lane).
 *
 * One Host has more than one cover root, and this module is the ONE place that says
 * how they are put in order:
 *
 * - the READ root is the stable root every cover read goes through;
 * - the WRITE root is the explicitly authorised purpose root of the candidate
 *   PRODUCTION. It is never the read root and never a derived fallback.
 *
 * A candidate that was produced into the write root has to stay readable, so a read
 * is asked of BOTH roots. The list is built here and nowhere else, so every reader
 * of a cover root asks the same roots in the same order.
 *
 * This module holds no fact and no side effect: it is the list, and the list is
 * Host configuration. Nothing outside it is ever opened.
 */

/**
 * The roots a cover read may go through, in order.
 *
 * The named root comes first, then the rest, and the same root never appears twice.
 * A blank name is not a root.
 */
export function coverRootsOf(input: {
  readonly private_candidate_root: string;
  readonly private_candidate_roots?: readonly string[] | undefined;
}): readonly string[] {
  const roots: string[] = [input.private_candidate_root];
  for (const root of input.private_candidate_roots ?? []) {
    if (typeof root !== 'string' || root.trim().length === 0) continue;
    if (!roots.includes(root)) roots.push(root);
  }
  return roots;
}

/**
 * The root the named file lives in.
 *
 * The roots are asked in order and the first one that carries the file is the one the
 * fact is resolved against. A file that is in none of them is resolved against the
 * first root, which is exactly what a Host with a single root always did: the bytes
 * are then missing, and the reader of those bytes refuses them.
 */
export function coverRootCarrying(roots: readonly string[], relativePath: string): string {
  for (const root of roots) {
    try {
      if (existsSync(join(resolve(root), relativePath))) return root;
    } catch {
      // A root that cannot be asked is a root that carries nothing.
    }
  }
  return roots[0]!;
}
