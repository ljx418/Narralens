import type { ReviewPackage, RunScope } from '../../contracts/agent-driven-types.js';
import { chapterKeyForParagraphs } from './chapter-identity.js';

/**
 * NL-013 D-05 · the Host-only scope of a review package.
 *
 * The scope is a **Host fact**, never a request field: it is derived from the facts the
 * Host itself persisted for the run (its scope, its template and its plan step). A
 * caller may not submit a chapter id, and a caller that does submit one cannot change
 * what is written: the value in `PublishReviewPackageInput.chapter_id` is ignored, and
 * the derived value is what the package document, the checkpoint entry and the gate
 * carry.
 *
 * Two shapes exist, and only two:
 *
 * - `chapter` — the package reviews ONE declared chapter. The key is the content
 *   address of that chapter's ordered paragraph set, so it is the SAME key the chapter
 *   index publishes for that chapter.
 * - `project` — the package reviews the project as a whole. This is only allowed when
 *   the producer facts PROVE it: either the package is not a chapter package, or the
 *   run's profile declares no chapter at all.
 *
 * A missing, duplicated, overlapping or otherwise unbindable chapter declaration is
 * REFUSED before any package or gate is written.
 */

/** The scope of one review package. */
export type ReviewScope =
  | { readonly kind: 'chapter'; readonly chapter_key: string; readonly paragraph_ids: readonly string[] }
  | { readonly kind: 'project' };

/** Why a scope could not be derived. */
export type ReviewScopeRefusalReason =
  /** The run declares a chapter, but the declaration names no paragraph. */
  | 'missing_chapter_declaration'
  /** The declaration names the same paragraph twice, or cannot be bound to one chapter. */
  | 'ambiguous_chapter_declaration'
  /** The package claims a chapter the producing step cannot have produced. */
  | 'conflicting_chapter_declaration';

export interface ReviewScopeRefusal {
  readonly reason: ReviewScopeRefusalReason;
  readonly detail: string;
}

export interface ReviewScopeResult {
  readonly scope: ReviewScope | null;
  readonly refusal: ReviewScopeRefusal | null;
}

const refuse = (reason: ReviewScopeRefusalReason, detail: string): ReviewScopeResult => ({
  scope: null,
  refusal: { reason, detail },
});

/** The package kind that reviews one declared chapter. */
export const CHAPTER_SCOPED_PACKAGE_KIND: ReviewPackage['kind'] = 'first_chapter';

/** The plan step that produces the chapter-scoped package. */
export const CHAPTER_SCOPED_STEP_ID = 'first_chapter';

/**
 * The chapter declaration of a run scope, or `null` when the profile declares none.
 *
 * The research profile is the only profile whose persisted scope declares a chapter:
 * `research_inputs.first_chapter_paragraph_ids` is the ordered paragraph set of the
 * one chapter its first-chapter stage produces. The other profiles declare no chapter,
 * and their first-chapter package is a project-scoped package.
 */
export function declaredChapterParagraphs(scope: RunScope): readonly string[] | null {
  if (scope.template_id !== 'personal-research-film') return null;
  const ids = scope.research_inputs.first_chapter_paragraph_ids;
  return Array.isArray(ids) ? (ids as readonly string[]) : null;
}

/**
 * The validation of a declared chapter, without deriving any scope.
 *
 * It is used by the run preparation too: a run whose declaration is broken never gets
 * a gate, because a gate that names a chapter it cannot bind is worse than no gate.
 */
export function validateChapterDeclaration(
  scope: RunScope,
): { readonly paragraph_ids: readonly string[] | null; readonly refusal: ReviewScopeRefusal | null } {
  const declared = declaredChapterParagraphs(scope);
  if (declared === null) return { paragraph_ids: null, refusal: null };
  if (declared.length === 0) {
    return {
      paragraph_ids: null,
      refusal: {
        reason: 'missing_chapter_declaration',
        detail: 'The run scope declares a chapter with no paragraph',
      },
    };
  }
  for (const id of declared) {
    if (typeof id !== 'string' || id.length === 0) {
      return {
        paragraph_ids: null,
        refusal: {
          reason: 'missing_chapter_declaration',
          detail: 'The run scope declares a chapter with a paragraph that has no id',
        },
      };
    }
  }
  if (new Set(declared).size !== declared.length) {
    return {
      paragraph_ids: null,
      refusal: {
        reason: 'ambiguous_chapter_declaration',
        detail: 'The run scope declares a chapter that names a paragraph twice',
      },
    };
  }
  return { paragraph_ids: [...declared], refusal: null };
}

/**
 * The scope of one published package.
 *
 * `scope` is the run's persisted scope, `package_kind` is the kind of package being
 * published and `producing_step` is the plan step that produced it.
 */
export function deriveReviewScope(input: {
  readonly scope: RunScope;
  readonly package_kind: ReviewPackage['kind'];
  readonly producing_step: string;
}): ReviewScopeResult {
  const declaration = validateChapterDeclaration(input.scope);
  if (declaration.refusal !== null) {
    return refuse(declaration.refusal.reason, declaration.refusal.detail);
  }
  if (input.package_kind !== CHAPTER_SCOPED_PACKAGE_KIND) {
    // Not a chapter package: the producer facts prove the project scope.
    return { scope: { kind: 'project' }, refusal: null };
  }
  if (input.producing_step !== CHAPTER_SCOPED_STEP_ID) {
    return refuse(
      'conflicting_chapter_declaration',
      `The step ${input.producing_step} cannot produce a chapter-scoped package`,
    );
  }
  if (declaration.paragraph_ids === null) {
    // The profile declares no chapter at all: the package is project-scoped, and the
    // null chapter id is a producer fact, not a missing value.
    return { scope: { kind: 'project' }, refusal: null };
  }
  return {
    scope: {
      kind: 'chapter',
      chapter_key: chapterKeyForParagraphs(declaration.paragraph_ids),
      paragraph_ids: declaration.paragraph_ids,
    },
    refusal: null,
  };
}

/** The chapter id a package or a gate carries for this scope. */
export function chapterIdOfScope(scope: ReviewScope): string | null {
  return scope.kind === 'chapter' ? scope.chapter_key : null;
}

/**
 * The chapter id of a gate, derived from the run scope alone.
 *
 * The gate is created before any package exists, so its chapter identity has to come
 * from the same declaration the package will bind. A profile that declares no chapter
 * leaves the gate's chapter id null.
 */
export function gateChapterId(scope: RunScope, gateKind: string): string | null {
  if (gateKind !== CHAPTER_SCOPED_STEP_ID) return null;
  const declaration = validateChapterDeclaration(scope);
  if (declaration.refusal !== null || declaration.paragraph_ids === null) return null;
  return chapterKeyForParagraphs(declaration.paragraph_ids);
}
