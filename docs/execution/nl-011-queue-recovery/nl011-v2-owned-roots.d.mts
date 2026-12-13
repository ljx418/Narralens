/**
 * The types of `nl011-v2-owned-roots.mjs`.
 *
 * The module itself is plain ESM JavaScript, so that the driver (a `.ts` file) and the
 * test (a `.ts` file) share ONE implementation of the creation of an owned root.
 * This declaration is what the TypeScript side sees.
 */

/** What is at the place where a root has to be. */
export interface RootPlaceFacts {
  /** Whether anything is there. */
  readonly exists: boolean;
  /** Whether what is there is a link. */
  readonly is_link: boolean;
  /** Whether what is there is a directory. */
  readonly is_dir: boolean;
  /** The permission bits of what is there. */
  readonly mode: number;
  /** Whether what is there is a directory nobody but this user can reach. */
  readonly private: boolean;
}

/** The creation of a root that production will accept. */
export interface PrivateRootFacts {
  /** The root. */
  readonly path: string;
  /** The permission bits of the root after the creation. */
  readonly mode: number;
  /** Whether the root is private after the creation. */
  readonly private: boolean;
  /** Whether something was there before. */
  readonly existed_before: boolean;
  /** Whether what was there before was already private. */
  readonly was_private_before: boolean;
  /** Whether what was there before was a link. */
  readonly was_link_before: boolean;
}

/** What is at the place where a root has to be. */
export declare function describeRootMode(path: string): RootPlaceFacts;
/** The creation of a root that production will accept. */
export declare function createPrivateRoot(path: string): PrivateRootFacts;
/** The roots the round creates under its acceptance root. */
export declare function createRoundRoots(acceptanceRoot: string): readonly PrivateRootFacts[];
