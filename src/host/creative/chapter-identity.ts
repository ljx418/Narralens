import { canonicalDigest } from './digest.js';

/**
 * The content address of a declared chapter.
 *
 * A chapter's identity is the ORDERED set of its paragraph ids — never its title, its
 * ordinal or its position in a list. The key is a content address over that set, so it
 * survives a reorder of the chapters and it changes exactly when the chapter's
 * membership changes, which is the moment the chapter stops being the chapter an
 * anchor named.
 *
 * The one implementation of that address lives here, so the package/gate writer
 * (`review-scope.ts`) and the index reader (`agent-driven/chapter-index.ts`) cannot
 * drift apart: a chapter-scoped package and the chapter it binds are the SAME key by
 * construction, not by two agreeing implementations.
 */
export function chapterKeyForParagraphs(paragraphIds: readonly string[]): string {
  return `chapter-${canonicalDigest(paragraphIds).slice(0, 32)}`;
}
