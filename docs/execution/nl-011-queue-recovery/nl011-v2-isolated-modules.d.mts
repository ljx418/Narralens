/**
 * The types of `nl011-v2-isolated-modules.mjs`.
 *
 * The module itself is plain ESM JavaScript, so that the candidate builder (a `.mjs`)
 * and the driver (a `.ts` gate) share ONE implementation of the copy and of the audit.
 * This declaration is what the TypeScript side sees.
 */

/** What an audit of a dependency tree found. */
export interface ModuleTreeFacts {
  /** The files of the tree. */
  readonly files: number;
  /** The bytes of the tree. */
  readonly bytes: number;
  /** The links of the tree. */
  readonly links: number;
  /** The links that leave the root the tree has to stay inside. */
  readonly escaping: number;
  /** The links whose target is not there. */
  readonly broken: number;
  /** The digest of the inventory of the links. */
  readonly digest: string;
}

/** A materialized dependency tree and the audit of it. */
export interface MaterializedModules extends ModuleTreeFacts {
  /** The tree the copy was made from. */
  readonly source: string;
  /** The copy. */
  readonly target: string;
  /** True when every link of the copy stays inside it and every target is there. */
  readonly verified: boolean;
}

/** What is at the place where the dependency tree has to be. */
export interface ModulePathFacts {
  /** Whether anything is there. */
  readonly exists: boolean;
  /** Whether what is there is a link. */
  readonly is_link: boolean;
  /** Whether what is there is a directory. */
  readonly is_dir: boolean;
  /** The target of the link, when it is a link. */
  readonly target: string;
}

/** The copy of a dependency tree, and what was at the place before it. */
export interface ReplacedModules extends MaterializedModules {
  /** What was at the place before the copy. */
  readonly replaced: ModulePathFacts;
}

/** Whether a path is inside a root. */
export declare function isInside(root: string, path: string): boolean;
/** The inventory of a dependency tree. */
export declare function auditModuleTree(root: string, modulesPath: string): ModuleTreeFacts;
/** What is at the place where the dependency tree has to be. */
export declare function describeModulePath(path: string): ModulePathFacts;
/** The copy of a dependency tree, whatever was at the place before. */
export declare function replaceWithMaterializedCopy(source: string, target: string): ReplacedModules;
/** The copy of a dependency tree, and the proof that it is independent of its source. */
export declare function materializeModules(source: string, target: string): MaterializedModules;
