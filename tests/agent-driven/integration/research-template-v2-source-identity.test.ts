import { it, expect } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { ModuleKind, ScriptTarget, transpileModule } from 'typescript';
import type { DatabaseSync } from 'node:sqlite';
import { RevisionStore } from '../../../src/host/projects/revision-store.js';
import {
  agentSchemaMigrationSource,
  agentSchemaReceiptDdl,
  applyAgentSchema,
  enableResearchTemplateSchema,
} from '../../../src/host/agent-driven/agent-schema.js';
import {
  migrateResearchTemplateV2Schema,
  researchTemplateV2Source,
} from '../../../src/host/agent-driven/research-template-v2-schema.js';
import { canonicalDigest } from '../../../src/host/creative/digest.js';
import {
  computeV2SourceIdentity,
  extraCoveredDependencies,
  fileSystemV2SourceReader,
  isPublishedV2SourceIdentity,
  localImportEdges,
  localRuntimeImports,
  normalizeV2ImplementationSource,
  parseV2SourceManifest,
  publishedHistoricalV2SourceIdentities,
  renderV2SourceManifest,
  replaceV2IdentitySlot,
  resolveLocalDependency,
  retainedSupersetMembers,
  uncoveredLocalDependencies,
  verifyV2SourceIdentity,
  v2SourceClosure,
  V2_PUBLISHED_CURRENT_IDENTITY_DIGEST,
  V2_PUBLISHED_CURRENT_IDENTITY_MANIFEST_PATH,
  V2_PUBLISHED_CURRENT_IDENTITY_MANIFEST_SHA256,
  V2_SOURCE_CLOSURE_ENTRIES,
  V2_SOURCE_CLOSURE_SEMANTICS,
  V2_SOURCE_EXCLUDED_DEPENDENCIES,
  V2_SOURCE_IDENTITY_DIGEST,
  V2_SOURCE_IDENTITY_SLOT,
  V2_SOURCE_IMPLEMENTATION_PATHS,
  V2_SOURCE_MANIFEST_PATH,
  V2_SOURCE_RETAINED_SUPERSET_MEMBERS,
  V2_SOURCE_SQL_PATH,
  type V2SourceReader,
} from '../../../src/host/agent-driven/research-template-v2-identity.js';

const sha = (value: string): string => createHash('sha256').update(value, 'utf8').digest('hex');

/** The root of the repository, the way a specifier that names a path is read. */
const repositoryRoot = (): string => fileURLToPath(new URL('../../../', import.meta.url));

/** A reader that serves the shipped tree with a mutation applied to some of it. */
const readerOver = (
  mutations: Record<string, (text: string) => string | null>,
): V2SourceReader => ({
  read(relativePath: string): string | null {
    const text = fileSystemV2SourceReader.read(relativePath);
    if (text === null) return null;
    const mutation = mutations[relativePath];
    return mutation ? mutation(text) : text;
  },
});

/** A reader that serves the shipped tree plus the files the test invents. */
const readerWith = (
  extra: Record<string, string>,
  mutations: Record<string, (text: string) => string | null> = {},
): V2SourceReader => ({
  read(relativePath: string): string | null {
    if (Object.prototype.hasOwnProperty.call(extra, relativePath)) return extra[relativePath]!;
    const text = fileSystemV2SourceReader.read(relativePath);
    if (text === null) return null;
    const mutation = mutations[relativePath];
    return mutation ? mutation(text) : text;
  },
});

/** A mutation that has to hit, so a silent no-op cannot pass as evidence. */
const replaceOnce = (text: string, from: string, to: string): string => {
  if (!text.includes(from)) throw new Error(`MUTATION_TARGET_ABSENT:${from}`);
  return text.replace(from, to);
};

const SCHEMA_MODULE = 'src/host/agent-driven/research-template-v2-schema.ts';
const IDENTITY_MODULE = 'src/host/agent-driven/research-template-v2-identity.ts';

/** A database at the research-v1 state. */
const researchV1Database = (store: RevisionStore, path: string): void => {
  store.compose((db) => applyAgentSchema(db));
  store.compose((db) => enableResearchTemplateSchema(db, path));
};

/** Everything the database holds, so a refusal can be compared with its origin. */
const logicalSnapshot = (db: DatabaseSync): string => {
  const objects = db
    .prepare("SELECT type,name,tbl_name,sql FROM sqlite_schema ORDER BY type,name")
    .all();
  const tables = db
    .prepare(
      "SELECT name FROM sqlite_schema WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name",
    )
    .all() as { name: string }[];
  const data: Record<string, unknown[]> = {};
  for (const table of tables) data[table.name] = db.prepare(`SELECT * FROM "${table.name}"`).all();
  return JSON.stringify({ objects, data });
};

it('publishes an identity the shipped bytes reproduce', () => {
  const identity = computeV2SourceIdentity();
  // The pin in the identity module and the bytes on disk agree.
  expect(identity.digest).toBe(V2_SOURCE_IDENTITY_DIGEST);
  expect(() => verifyV2SourceIdentity()).not.toThrow();
  // The published manifest is the tool's own rendering, so the build gate is green.
  const manifestText = fileSystemV2SourceReader.read(V2_SOURCE_MANIFEST_PATH)!;
  expect(manifestText).toBe(renderV2SourceManifest(identity));
  const manifest = parseV2SourceManifest(manifestText);
  expect(manifest.identity_sha256).toBe(identity.digest);
  expect(manifest.files.map((file) => file.path)).toEqual([
    V2_SOURCE_SQL_PATH,
    ...V2_SOURCE_IMPLEMENTATION_PATHS,
  ]);
});

it('covers the control implementation and the exact SQL bytes', () => {
  const identity = computeV2SourceIdentity();
  const byPath = new Map(identity.files.map((file) => [file.path, file]));
  // The SQL is covered byte for byte; no normalisation touches it.
  const sqlText = fileSystemV2SourceReader.read(V2_SOURCE_SQL_PATH)!;
  expect(byPath.get(V2_SOURCE_SQL_PATH)?.sha256).toBe(sha(sqlText));
  expect(byPath.get(V2_SOURCE_SQL_PATH)?.role).toBe('sql');
  // The implementation is covered after the one digest slot has been replaced.
  for (const path of V2_SOURCE_IMPLEMENTATION_PATHS) {
    const text = fileSystemV2SourceReader.read(path)!;
    expect(byPath.get(path)?.sha256).toBe(sha(normalizeV2ImplementationSource(text)));
    expect(byPath.get(path)?.role).toBe('implementation');
  }
  // The normalisation is not a no-op on the module that carries the pin.
  const identityText = fileSystemV2SourceReader.read(IDENTITY_MODULE)!;
  expect(sha(identityText)).not.toBe(byPath.get(IDENTITY_MODULE)?.sha256);
  expect(normalizeV2ImplementationSource(identityText)).toContain(V2_SOURCE_IDENTITY_SLOT);
});

it('changes the identity when the implementation control flow changes', () => {
  const reader = readerOver({
    [SCHEMA_MODULE]: (text) =>
      replaceOnce(
        text,
        "if (!matchesFrozenAgentSchema(db, target, baseDDL)) throw new Error('RESEARCH_V2_TARGET_DRIFT');",
        "if (false) throw new Error('RESEARCH_V2_TARGET_DRIFT');",
      ),
  });
  const identity = computeV2SourceIdentity(reader);
  expect(identity.digest).not.toBe(V2_SOURCE_IDENTITY_DIGEST);
  expect(() => verifyV2SourceIdentity(reader)).toThrow(/V2_SOURCE_IDENTITY_DRIFT/);
});

it('changes the identity when the SQL bytes change', () => {
  const reader = readerOver({
    [V2_SOURCE_SQL_PATH]: (text) => replaceOnce(text, "'clip.prepare','1'", "'snapshot.render','1'"),
  });
  const identity = computeV2SourceIdentity(reader);
  expect(identity.digest).not.toBe(V2_SOURCE_IDENTITY_DIGEST);
  expect(() => verifyV2SourceIdentity(reader)).toThrow(/V2_SOURCE_IDENTITY_DRIFT/);
});

it('is not self-referential: the digest slot does not change the identity', () => {
  const text = fileSystemV2SourceReader.read(IDENTITY_MODULE)!;
  const repinned = replaceV2IdentitySlot(text, 'a'.repeat(64));
  // The bytes on disk changed ...
  expect(repinned).not.toBe(text);
  expect(sha(repinned)).not.toBe(sha(text));
  // ... and the identity did not, because the slot is normalised away.
  const reader = readerOver({ [IDENTITY_MODULE]: () => repinned });
  expect(computeV2SourceIdentity(reader).digest).toBe(V2_SOURCE_IDENTITY_DIGEST);
  expect(() => verifyV2SourceIdentity(reader)).not.toThrow();
});

it('rejects a stale pin and a stale manifest', () => {
  // A pin that no longer describes the bytes.
  expect(() => verifyV2SourceIdentity(fileSystemV2SourceReader, '0'.repeat(64))).toThrow(
    /V2_SOURCE_IDENTITY_DRIFT/,
  );
  // A manifest that lists a digest the bytes do not produce.
  const manifest = parseV2SourceManifest(fileSystemV2SourceReader.read(V2_SOURCE_MANIFEST_PATH)!);
  const staleEntry = {
    ...manifest,
    files: manifest.files.map((file) =>
      file.role === 'sql' ? { ...file, sha256: 'b'.repeat(64) } : file,
    ),
  };
  expect(() =>
    verifyV2SourceIdentity(
      readerOver({ [V2_SOURCE_MANIFEST_PATH]: () => JSON.stringify(staleEntry, null, 2) }),
    ),
  ).toThrow(/V2_SOURCE_MANIFEST_DRIFT/);
  // A manifest whose own identity field is stale.
  const staleIdentity = { ...manifest, identity_sha256: 'c'.repeat(64) };
  expect(() =>
    verifyV2SourceIdentity(
      readerOver({ [V2_SOURCE_MANIFEST_PATH]: () => JSON.stringify(staleIdentity, null, 2) }),
    ),
  ).toThrow(/V2_SOURCE_MANIFEST_IDENTITY_DRIFT/);
  // A manifest that is not there at all.
  expect(() =>
    verifyV2SourceIdentity(readerOver({ [V2_SOURCE_MANIFEST_PATH]: () => null })),
  ).toThrow(/V2_SOURCE_MANIFEST_ABSENT/);
});

it('rejects a manifest whose closure metadata does not match the identity', () => {
  const manifest = parseV2SourceManifest(fileSystemV2SourceReader.read(V2_SOURCE_MANIFEST_PATH)!);
  // Only the closure metadata is altered. The file list and the identity digest stay
  // exactly as they are, so a verifier that looked at nothing else would accept it.
  const tampered = {
    ...manifest,
    closure: { ...manifest.closure, retained_superset_members: [] },
  };
  expect(() =>
    verifyV2SourceIdentity(
      readerOver({ [V2_SOURCE_MANIFEST_PATH]: () => JSON.stringify(tampered, null, 2) }),
    ),
  ).toThrow(/V2_SOURCE_MANIFEST_CLOSURE_DRIFT/);
  // The same tamper with a different member list is refused in the same way.
  const renamed = {
    ...manifest,
    closure: {
      ...manifest.closure,
      retained_superset_members: ['src/contracts/some-other-contract.ts'],
    },
  };
  expect(() =>
    verifyV2SourceIdentity(
      readerOver({ [V2_SOURCE_MANIFEST_PATH]: () => JSON.stringify(renamed, null, 2) }),
    ),
  ).toThrow(/V2_SOURCE_MANIFEST_CLOSURE_DRIFT/);
  // And the untouched manifest is still accepted, so the guard is not simply refusing
  // every manifest.
  expect(() => verifyV2SourceIdentity()).not.toThrow();
});

it('refuses the migration when the source identity does not match, and writes nothing', () => {
  const dir = mkdtempSync(join(tmpdir(), 'narralens-research-v2-identity-'));
  const path = join(dir, 'host.sqlite');
  const store = new RevisionStore(path);
  try {
    researchV1Database(store, path);
    const before = store.compose((db) => logicalSnapshot(db));
    const reader = readerOver({
      [V2_SOURCE_SQL_PATH]: (text) => replaceOnce(text, "'clip.prepare','1'", "'snapshot.render','1'"),
    });
    expect(() =>
      store.compose((db) =>
        migrateResearchTemplateV2Schema(
          db,
          path,
          agentSchemaMigrationSource(),
          agentSchemaReceiptDdl(),
          {},
          reader,
        ),
      ),
    ).toThrow(/V2_SOURCE_IDENTITY_DRIFT/);
    // Nothing was written: no v2 namespace, no v2 row, no receipt.
    expect(store.compose((db) => logicalSnapshot(db))).toBe(before);
    expect(
      store.compose((db) =>
        db
          .prepare("SELECT count(*) AS n FROM sqlite_schema WHERE name GLOB 'research_template_v2_*'")
          .get()?.n,
      ),
    ).toBe(0);
    expect(
      store.compose((db) =>
        db.prepare("SELECT count(*) AS n FROM cp_a0_template_version WHERE version=2").get()?.n,
      ),
    ).toBe(0);
  } finally {
    store.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

it('covers the runtime import closure and names the member it carries beyond it', () => {
  // The covered set contains the whole runtime import closure, in both directions:
  // nothing the closure reaches is left out, and nothing is carried that the closure
  // no longer reaches, except the members the identity module names.
  expect(uncoveredLocalDependencies()).toEqual([]);
  expect(extraCoveredDependencies()).toEqual([]);
  // The closure is recomputed from the bytes on disk, so it is a fact about the tree.
  // 75 files: the 73 of the frozen contract plus the two that the tree itself grew.
  // `src/host/creative/fixed-workflow-service.ts` imports `./review-scope.js` as a
  // value import, so `src/host/creative/review-scope.ts` is loaded before the v2
  // migration can run; `review-scope.ts` imports `./chapter-identity.js` as a value
  // import too, so `src/host/creative/chapter-identity.ts` is loaded with it. Both
  // are runtime edges, so both belong in the closure - the count is a fact about the
  // bytes, not a number that may be pinned to an older tree. The covered set is
  // therefore 75 + 1 named retained member = 76 implementation files, and the
  // manifest carries 76 + the versioned SQL = 77 files.
  const closure = v2SourceClosure();
  expect(closure.length).toBe(75);
  // The covered set is exactly the closure plus the named superset members, and the
  // superset is published, so a reader never has to guess why a file is covered.
  expect(retainedSupersetMembers()).toEqual([...V2_SOURCE_RETAINED_SUPERSET_MEMBERS]);
  expect(retainedSupersetMembers()).toEqual(['src/contracts/agent-driven-types.ts']);
  // The sole retained member is not in the runtime closure: it is a named extra, and
  // the covered set is the closure plus that name.
  expect(closure).not.toContain('src/contracts/agent-driven-types.ts');
  expect([...V2_SOURCE_IMPLEMENTATION_PATHS].sort()).toEqual(
    [...closure, ...V2_SOURCE_RETAINED_SUPERSET_MEMBERS].sort(),
  );
  // Nothing is excluded: the exclusion list is published empty.
  expect(V2_SOURCE_EXCLUDED_DEPENDENCIES).toEqual([]);
  // The revision store is inside the closure and inside the identity: the migration
  // runs on the connection it owns, so dropping it would make the identity a
  // statement about a migration that cannot run.
  expect(V2_SOURCE_IMPLEMENTATION_PATHS).toContain('src/host/projects/revision-store.ts');
  const schemaText = fileSystemV2SourceReader.read(SCHEMA_MODULE)!;
  expect(schemaText).toContain("from '../projects/revision-store.js'");
  // The closure reaches the contract data and the media policy module as well: they
  // are imported by the modules on the path, so their bytes are part of the code that
  // runs before the migration does.
  expect(V2_SOURCE_IMPLEMENTATION_PATHS).toContain('contracts/agent-driven-a.schema.json');
  expect(V2_SOURCE_IMPLEMENTATION_PATHS).toContain('src/host/render/media-process-policy.mjs');
  // The published manifest says what the set is, in words.
  const manifest = parseV2SourceManifest(fileSystemV2SourceReader.read(V2_SOURCE_MANIFEST_PATH)!);
  expect(manifest.closure.semantics).toBe(V2_SOURCE_CLOSURE_SEMANTICS);
  expect(manifest.closure.retained_superset_members).toEqual([
    ...V2_SOURCE_RETAINED_SUPERSET_MEMBERS,
  ]);
});

it('reads the import edges the way the TypeScript toolchain does', () => {
  // Prose talks about imports. A sentence that says "the app may not import the Host"
  // must not swallow the import statement that follows it and turn a type-only import
  // into a value edge: that is how a module ended up in the manifest with a claim the
  // manifest could not back.
  const prose = [
    '/** the app may not import the Host. One function, two callers. */',
    "import type { Brief } from './agent-driven-types.js';",
    "import { epochSecondsToIso } from './time.js';",
  ].join('\n');
  expect(localImportEdges(prose)).toEqual([
    { specifier: './agent-driven-types.js', typeOnly: true },
    { specifier: './time.js', typeOnly: false },
  ]);
  // A type-only specifier inside a value import is still a value import, because the
  // other bindings are values; a specifier list of nothing but types is erased.
  expect(localImportEdges("import { type A, B } from './x.js';")).toEqual([
    { specifier: './x.js', typeOnly: false },
  ]);
  expect(localImportEdges("import { type A } from './x.js';")).toEqual([
    { specifier: './x.js', typeOnly: true },
  ]);
  // A re-export loads the module, and a literal dynamic import loads it when reached.
  expect(localImportEdges("export { x } from './y.js';")).toEqual([
    { specifier: './y.js', typeOnly: false },
  ]);
  expect(localImportEdges("const z = await import('./w.js');")).toEqual([
    { specifier: './w.js', typeOnly: false },
  ]);
});

it('finds the import that a string literal cannot hide', () => {
  // MAIN's minimal source, reported against the regex scanner: a block-comment
  // delimiter inside a string literal used to open a "comment" that ran past the
  // import statement, and the dependency vanished from the closure. A file that is
  // missing from the closure is missing from the pin, so nothing downstream could
  // notice it.
  const minimal = 'const opener = "/*"; import "./target.js"; const closer = "*/";';
  expect(localImportEdges(minimal)).toEqual([{ specifier: './target.js', typeOnly: false }]);
  expect(localRuntimeImports(minimal)).toEqual(['./target.js']);
  // A double slash inside a string literal is not a comment either.
  const url = 'const url = "https://example.com/x"; import "./target.js";';
  expect(localImportEdges(url)).toEqual([{ specifier: './target.js', typeOnly: false }]);
  // A template literal and a regular expression literal are values, not comments,
  // and neither of them hides the import that follows it.
  const mixed = [
    'const tpl = `/* not a comment */`;',
    'const re = /[/*]/g;',
    'const line = "// not a comment";',
    'import "./target.js";',
  ].join('\n');
  expect(localImportEdges(mixed)).toEqual([{ specifier: './target.js', typeOnly: false }]);
  // The same source, read by the compiler, sees exactly one import declaration.
  const emitted = transpileModule(minimal, {
    compilerOptions: { module: ModuleKind.ESNext, target: ScriptTarget.ES2022 },
  }).outputText;
  expect(emitted).toContain('import "./target.js"');
});

it('tells a type-only edge from a runtime edge', () => {
  const cases: { source: string; typeOnly: boolean }[] = [
    { source: "import type { A } from './a.js';", typeOnly: true },
    { source: "import { type A } from './a.js';", typeOnly: true },
    { source: "import { type A, B } from './a.js';", typeOnly: false },
    { source: "import D, { type A } from './a.js';", typeOnly: false },
    { source: "import * as NS from './a.js';", typeOnly: false },
    { source: "import './a.js';", typeOnly: false },
    { source: "export { x } from './a.js';", typeOnly: false },
    { source: "export type { x } from './a.js';", typeOnly: true },
    { source: "export { type x } from './a.js';", typeOnly: true },
    { source: "export * from './a.js';", typeOnly: false },
    { source: "export * as ns from './a.js';", typeOnly: false },
    { source: "const m = await import('./a.js');", typeOnly: false },
    // A dynamic import in a type position is a type query: TypeScript erases it and
    // the module is never loaded, so the runtime closure stays exact.
    { source: "type T = import('./a.js').Thing;", typeOnly: true },
  ];
  for (const testCase of cases) {
    expect(localImportEdges(testCase.source), testCase.source).toEqual([
      { specifier: './a.js', typeOnly: testCase.typeOnly },
    ]);
  }
});

it('finds the import that the import options carry', () => {
  // `import(specifier, options)` is legal: the options argument is an ordinary
  // expression, and it can hold an executable nested import. The options are
  // evaluated when the call is made, so the nested module is loaded even when the
  // outer import then fails - a dependency the pin has to see.
  expect(localImportEdges("import('./a.js', { with: { type: import('./nested.js') } });")).toEqual([
    { specifier: './a.js', typeOnly: false },
    { specifier: './nested.js', typeOnly: false },
  ]);
  // The options argument can be the nested import itself, and the nested import
  // can sit inside a function body in the options.
  expect(localImportEdges("import('./a.js', import('./nested.js'));")).toEqual([
    { specifier: './a.js', typeOnly: false },
    { specifier: './nested.js', typeOnly: false },
  ]);
  expect(
    localImportEdges("import('./a.js', { with: { type: (() => import('./nested.js'))() } });"),
  ).toEqual([
    { specifier: './a.js', typeOnly: false },
    { specifier: './nested.js', typeOnly: false },
  ]);
  // Import attributes on their own are not an edge: a plain attributes call stays
  // one edge, and no nested edge is invented for it.
  expect(localImportEdges("import('./a.json', { with: { type: 'json' } });")).toEqual([
    { specifier: './a.json', typeOnly: false },
  ]);
  // The compiler keeps the nested import in the emitted output: it is code that
  // runs, not a type that is erased.
  const emitted = transpileModule("import('./a.js', { with: { type: import('./nested.js') } });", {
    compilerOptions: { module: ModuleKind.ESNext, target: ScriptTarget.ES2022 },
  }).outputText;
  expect(emitted).toContain("import('./nested.js')");
});

it('places a specifier the way the Host resolves it', () => {
  const importer = 'src/host/agent-driven/research-template-v2-identity.ts';
  const root = fileURLToPath(new URL('../../../', import.meta.url));
  // A relative specifier names the file next to the importer, through the
  // loader's extension substitution: "./x.js" is "./x.ts" in this repository.
  expect(resolveLocalDependency(importer, './research-template-v2-identity.js')).toEqual({
    kind: 'local',
    path: 'src/host/agent-driven/research-template-v2-identity.ts',
  });
  // The query names no file. The loader splits the specifier at the first "?"
  // before it resolves anything, so "./x.js?raw" is the same dependency as
  // "./x.js".
  expect(resolveLocalDependency(importer, './research-template-v2-identity.js?raw')).toEqual({
    kind: 'local',
    path: 'src/host/agent-driven/research-template-v2-identity.ts',
  });
  // The fragment is *not* split off. It stays in the request, and the loader
  // appends the extension to the request - so the fragment swallows what is
  // appended and the file the loader loads is the file the path names:
  // "./x.js#frag" is "./x.js", and the repository has no "./x.js".
  expect(() => resolveLocalDependency(importer, './research-template-v2-identity.js#frag')).toThrow(
    /V2_SOURCE_ABSENT/,
  );
  // An absolute path and a file: URL name the same file of this repository.
  const absolute = join(root, 'src/host/agent-driven/research-template-v2-identity.ts');
  expect(resolveLocalDependency(importer, absolute)).toEqual({
    kind: 'local',
    path: 'src/host/agent-driven/research-template-v2-identity.ts',
  });
  // The same file by a path with a "/./" in it. The containment check is made
  // on the normalised path, so the spelling does not change the answer.
  expect(resolveLocalDependency(importer, absolute.replace('/src/', '/./src/'))).toEqual({
    kind: 'local',
    path: 'src/host/agent-driven/research-template-v2-identity.ts',
  });
  expect(resolveLocalDependency(importer, pathToFileURL(absolute).href)).toEqual({
    kind: 'local',
    path: 'src/host/agent-driven/research-template-v2-identity.ts',
  });
  // A file name that contains an encoded "#" is a file name. The URL is decoded
  // exactly once, so the "#" stays a character of the name instead of becoming
  // a fragment boundary - in the relative spelling and in the file: URL alike.
  const hashed = 'src/host/agent-driven/probe#hash.ts';
  const hashedReader = readerWith({ [hashed]: 'export const v = 1;\n' });
  expect(resolveLocalDependency(importer, './probe%23hash.ts', hashedReader)).toEqual({
    kind: 'local',
    path: hashed,
  });
  expect(
    resolveLocalDependency(importer, pathToFileURL(join(root, hashed)).href, hashedReader),
  ).toEqual({ kind: 'local', path: hashed });
  // A bare specifier, a builtin and a URL of another scheme are loaded from
  // outside this repository, so they are not local dependencies.
  expect(resolveLocalDependency(importer, 'react')).toEqual({ kind: 'external' });
  expect(resolveLocalDependency(importer, 'node:fs')).toEqual({ kind: 'external' });
  expect(resolveLocalDependency(importer, 'https://example.com/x.js')).toEqual({
    kind: 'external',
  });
  // A file the repository does not have is refused, not dropped: a dependency the
  // scanner cannot place is a dependency the pin cannot see.
  expect(() => resolveLocalDependency(importer, './not-a-file.js')).toThrow(/V2_SOURCE_ABSENT/);
});

it('refuses a specifier that leaves the repository', () => {
  const importer = 'src/host/agent-driven/research-template-v2-identity.ts';
  // A relative specifier that climbs out of the repository names a file the
  // runtime would load and the identity cannot cover. It is refused: it is
  // never handed to the reader, and it is not called external.
  expect(() => resolveLocalDependency(importer, '../../../../outside.js')).toThrow(
    /V2_SOURCE_OUTSIDE_ROOT/,
  );
  // An absolute path outside the repository is refused the same way.
  expect(() => resolveLocalDependency(importer, '/etc/passwd')).toThrow(/V2_SOURCE_OUTSIDE_ROOT/);
  expect(() => resolveLocalDependency(importer, pathToFileURL('/etc/passwd').href)).toThrow(
    /V2_SOURCE_OUTSIDE_ROOT/,
  );
  // A file: URL that cannot be turned into a path is a malformed local form:
  // refused, not reported as something outside the repository.
  expect(() => resolveLocalDependency(importer, 'file://elsewhere/x.js')).toThrow(
    /V2_SOURCE_IMPORT_UNSUPPORTED:.*:malformed-file-url/,
  );
  // The reader refuses a path that escapes the root as well, so no escaped path
  // is ever read from outside the repository.
  expect(fileSystemV2SourceReader.read('../outside.ts')).toBeNull();
});

it('resolves the way the Host resolves it, importer by importer', () => {
  const dir = 'src/host/agent-driven';
  const helperTs = `${dir}/probe-helper.ts`;
  const helperJs = `${dir}/probe-helper.js`;
  const helperMts = `${dir}/probe-only-mts.mts`;
  const dirIndexTs = `${dir}/probe-dir/index.ts`;
  const dirFileTs = `${dir}/probe-dir.ts`;
  const reader = readerWith({
    [helperTs]: 'export const v = 1;\n',
    [helperJs]: 'export const v = 1;\n',
    [helperMts]: 'export const v = 1;\n',
    [dirIndexTs]: 'export const v = 1;\n',
    [dirFileTs]: 'export const v = 1;\n',
  });
  // The loader substitutes the extension only when the importer is a TypeScript
  // file. A TypeScript importer therefore reaches the ".ts" file ...
  expect(resolveLocalDependency(`${dir}/probe-importer.ts`, './probe-helper.js', reader)).toEqual({
    kind: 'local',
    path: helperTs,
  });
  // ... and a JavaScript importer reaches the ".js" file that sits next to it.
  expect(resolveLocalDependency(`${dir}/probe-importer.mjs`, './probe-helper.js', reader)).toEqual({
    kind: 'local',
    path: helperJs,
  });
  // The same difference decides a ".mjs" specifier: the loader substitutes
  // ".mts" for a TypeScript importer, and a JavaScript importer reaches the
  // request as it is written first and the substituted file second. Both of
  // them end up at the ".mts" file when there is no ".mjs" file next to it.
  expect(
    resolveLocalDependency(`${dir}/probe-importer.ts`, './probe-only-mts.mjs', reader),
  ).toEqual({ kind: 'local', path: helperMts });
  expect(
    resolveLocalDependency(`${dir}/probe-importer.mjs`, './probe-only-mts.mjs', reader),
  ).toEqual({ kind: 'local', path: helperMts });
  // A directory is resolved by an index file inside it. A TypeScript importer
  // reaches the file that sits next to the directory first ...
  expect(resolveLocalDependency(`${dir}/probe-importer.ts`, './probe-dir', reader)).toEqual({
    kind: 'local',
    path: dirFileTs,
  });
  // ... and every other importer reaches the index file inside it.
  expect(resolveLocalDependency(`${dir}/probe-importer.mjs`, './probe-dir', reader)).toEqual({
    kind: 'local',
    path: dirIndexTs,
  });
  expect(resolveLocalDependency(`${dir}/probe-importer.ts`, './probe-dir/', reader)).toEqual({
    kind: 'local',
    path: dirIndexTs,
  });
});

it('resolves an encoded directory to the file the Host loads', () => {
  const dir = 'src/host/agent-driven';
  const importer = `${dir}/probe-importer.ts`;
  // A "#" that belongs to a file name is written "%23" in a URL, and the
  // loader decodes the URL exactly once. So "./probe-encoded%23hash/" names the
  // directory "probe-encoded#hash" and the index file inside it.
  const encodedIndex = `${dir}/probe-encoded#hash/index.ts`;
  // The sibling file is there on purpose: a scanner that decodes the path and
  // then reads the decoded text as a URL turns the "#" into a fragment
  // boundary, and the sibling is what it would find.
  const sibling = `${dir}/probe-encoded`;
  const reader = readerWith({
    [encodedIndex]: 'export const v = 1;\n',
    [sibling]: 'export const v = 1;\n',
  });
  expect(resolveLocalDependency(importer, './probe-encoded%23hash/', reader)).toEqual({
    kind: 'local',
    path: encodedIndex,
  });
  // The same directory without the trailing slash is the same file.
  expect(resolveLocalDependency(importer, './probe-encoded%23hash', reader)).toEqual({
    kind: 'local',
    path: encodedIndex,
  });
  // The same through a `file:` URL, and through a JavaScript importer, whose
  // candidate order is the other way round.
  expect(
    resolveLocalDependency(
      importer,
      pathToFileURL(join(repositoryRoot(), 'src/host/agent-driven/probe-encoded#hash/')).href,
      reader,
    ),
  ).toEqual({ kind: 'local', path: encodedIndex });
  expect(
    resolveLocalDependency(`${dir}/probe-importer.mjs`, './probe-encoded%23hash/', reader),
  ).toEqual({ kind: 'local', path: encodedIndex });
  // The sibling is never the answer: it is not a file the request names.
  for (const specifier of [
    './probe-encoded%23hash/',
    './probe-encoded%23hash',
    pathToFileURL(join(repositoryRoot(), 'src/host/agent-driven/probe-encoded#hash/')).href,
  ]) {
    const target = resolveLocalDependency(importer, specifier, reader);
    expect(target.kind, specifier).toBe('local');
    expect(target.kind === 'local' ? target.path : null, specifier).not.toBe(sibling);
  }
});

it('reaches the file the Host reaches when the importer is a JavaScript one', () => {
  const dir = 'src/host/agent-driven';
  const jsImporter = `${dir}/probe-importer.mjs`;
  const tsImporter = `${dir}/probe-importer.ts`;
  const onlyTs = `${dir}/probe-only-ts.ts`;
  const onlyJs = `${dir}/probe-only-js.js`;
  const plainTs = `${dir}/probe-plain.ts`;
  const orderIndex = `${dir}/probe-order/index.ts`;
  const orderSibling = `${dir}/probe-order.ts`;
  const reader = readerWith({
    [onlyTs]: 'export const v = 1;\n',
    [onlyJs]: 'export const v = 1;\n',
    [plainTs]: 'export const v = 1;\n',
    [orderIndex]: 'export const v = 1;\n',
    [orderSibling]: 'export const v = 1;\n',
  });
  // A JavaScript importer reaches the request as it is written first ...
  expect(resolveLocalDependency(jsImporter, './probe-only-js.js', reader)).toEqual({
    kind: 'local',
    path: onlyJs,
  });
  // ... and the substituted file when the request names no file.
  expect(resolveLocalDependency(jsImporter, './probe-only-ts.js', reader)).toEqual({
    kind: 'local',
    path: onlyTs,
  });
  // A request that names no extension reaches the implicit list, ".ts" first.
  expect(resolveLocalDependency(jsImporter, './probe-only-ts', reader)).toEqual({
    kind: 'local',
    path: onlyTs,
  });
  expect(resolveLocalDependency(jsImporter, './probe-plain', reader)).toEqual({
    kind: 'local',
    path: plainTs,
  });
  // The same answers for a TypeScript importer, which reaches the substituted
  // file first.
  expect(resolveLocalDependency(tsImporter, './probe-only-ts.js', reader)).toEqual({
    kind: 'local',
    path: onlyTs,
  });
  expect(resolveLocalDependency(tsImporter, './probe-only-ts', reader)).toEqual({
    kind: 'local',
    path: onlyTs,
  });
  // The order of the directory index and the substituted file is the one
  // difference the kind of the importer makes: a TypeScript importer reaches
  // the file that sits next to the directory, a JavaScript importer reaches
  // the index file inside it.
  expect(resolveLocalDependency(tsImporter, './probe-order', reader)).toEqual({
    kind: 'local',
    path: orderSibling,
  });
  expect(resolveLocalDependency(jsImporter, './probe-order', reader)).toEqual({
    kind: 'local',
    path: orderIndex,
  });
});

it('reads a fragment as a fragment and not as a file name', () => {
  const dir = 'src/host/agent-driven';
  const importer = `${dir}/probe-importer.ts`;
  const fragJs = `${dir}/probe-frag.js`;
  const fragTs = `${dir}/probe-frag.ts`;
  const reader = readerWith({
    [fragJs]: 'export const v = 1;\n',
    [fragTs]: 'export const v = 1;\n',
    [`${dir}/probe-fragdir/index.ts`]: 'export const v = 1;\n',
  });
  // The loader appends the extension to the request, and the fragment
  // swallows what is appended, so the file the loader loads is the file the
  // path names - the ".ts" file next to it is not the answer.
  expect(resolveLocalDependency(importer, './probe-frag.js#frag', reader)).toEqual({
    kind: 'local',
    path: fragJs,
  });
  // A request that carries a fragment and names a directory fails in the
  // runtime: the fragment swallows the "/index.ts" the loader appends, so the
  // loader is left with the directory itself. The scanner refuses it as well
  // instead of naming an index file the runtime never loads.
  expect(() =>
    resolveLocalDependency(importer, './probe-fragdir#frag', reader),
  ).toThrow(/V2_SOURCE_ABSENT/);
});

it('follows the loader when the request carries an extension it does not map', () => {
  const dir = 'src/host/agent-driven';
  const importer = `${dir}/probe-importer.ts`;
  const unmappedJson = `${dir}/probe-unmapped.json`;
  const unmappedJsonTs = `${dir}/probe-unmapped.json.ts`;
  const onlyJson = `${dir}/probe-only-json.json`;
  const cts = `${dir}/probe-cts.cts`;
  const reader = readerWith({
    [unmappedJson]: '{}\n',
    [unmappedJsonTs]: 'export const v = 1;\n',
    [onlyJson]: '{}\n',
    [cts]: 'export const v = 1;\n',
  });
  // An extension the loader does not map is not replaced: the implicit list
  // is *appended* to the request, so "./probe-unmapped.json" is tried as
  // "./probe-unmapped.json.ts" before it is tried as "./probe-unmapped.json".
  expect(resolveLocalDependency(importer, './probe-unmapped.json', reader)).toEqual({
    kind: 'local',
    path: unmappedJsonTs,
  });
  // A request that names no extension reaches the ".json" of the implicit list
  // when nothing else is there.
  expect(resolveLocalDependency(importer, './probe-only-json', reader)).toEqual({
    kind: 'local',
    path: onlyJson,
  });
  // A ".cjs" request is mapped to ".cts" first, so the loader's answer is a
  // single file and the scanner does not have to refuse the form.
  expect(resolveLocalDependency(importer, './probe-cts.cjs', reader)).toEqual({
    kind: 'local',
    path: cts,
  });
  // An extension the loader maps is *replaced*, not appended to: the loader
  // reaches "./probe-mapped.mjs" itself and never the "./probe-mapped.mjs.ts"
  // that sits next to it.
  const mappedMjs = `${dir}/probe-mapped.mjs`;
  const mappedMjsTs = `${dir}/probe-mapped.mjs.ts`;
  const mappedReader = readerWith({
    [mappedMjs]: 'export const v = 1;\n',
    [mappedMjsTs]: 'export const v = 1;\n',
  });
  expect(resolveLocalDependency(importer, './probe-mapped.mjs', mappedReader)).toEqual({
    kind: 'local',
    path: mappedMjs,
  });
});

it('refuses every package import', () => {
  const importer = 'src/host/agent-driven/agent-schema.ts';
  // A "#name" specifier is resolved by Node against the "imports" map of the
  // nearest package.json. Neither that map nor the package scope that owns it
  // is an input the identity pins, so the scanner refuses the form instead of
  // guessing which file it names - and a wrong guess would name a file the
  // runtime does not load while dropping one it does.
  expect(() => resolveLocalDependency(importer, '#internal/thing')).toThrow(
    /V2_SOURCE_IMPORT_UNSUPPORTED:.*:package-import/,
  );
  // The refusal does not depend on the shape of the alias. An exact key, a
  // wildcard, a wildcard that ties with another one on the prefix length, a
  // target that climbs out of the package, and an alias the scope does not
  // declare are all refused - including when a package.json declares them.
  const scope = JSON.stringify({
    imports: {
      '#lib/*': './lib/*.js',
      '#lib/*.js': './lib/*.js',
      '#escape': '../outside.js',
    },
  });
  const reader = readerWith({ 'src/host/agent-driven/package.json': scope });
  for (const specifier of ['#lib/item', '#lib/item.js', '#escape', '#undeclared']) {
    expect(() => resolveLocalDependency(importer, specifier, reader), specifier).toThrow(
      /V2_SOURCE_IMPORT_UNSUPPORTED:.*:package-import/,
    );
  }
  // The shipped closure has no package import at all, so the refusal costs the
  // closure nothing: every edge of every covered file is checked.
  const packageImports = V2_SOURCE_IMPLEMENTATION_PATHS.flatMap((path) =>
    localImportEdges(fileSystemV2SourceReader.read(path)!, path)
      .filter((edge) => edge.specifier.startsWith('#'))
      .map((edge) => ({ path, edge })),
  );
  expect(packageImports).toEqual([]);
});

it('notices a dependency the covered set does not carry', () => {
  // The closure is a fact about the tree, so a covered module that starts to
  // import a file outside the covered set has to show up as an uncovered
  // dependency - that is what the build gate reads. A scanner that dropped the
  // edge would leave the pin claiming a set of files the runtime no longer
  // matches, and nothing downstream would notice.
  const hidden = 'src/host/agent-driven/hidden-dependency.ts';
  const reader = readerWith(
    { [hidden]: 'export const hidden = true;\n' },
    {
      [V2_SOURCE_CLOSURE_ENTRIES[0]]: (text) => `import './hidden-dependency.js';\n${text}`,
    },
  );
  expect(uncoveredLocalDependencies(reader)).toEqual([hidden]);
  expect(v2SourceClosure(reader)).toContain(hidden);
  // The same through a file: URL, which names the same file without being relative.
  const root = fileURLToPath(new URL('../../../', import.meta.url));
  const hiddenUrl = 'src/host/agent-driven/hidden-file-url.ts';
  const urlReader = readerWith(
    { [hiddenUrl]: 'export const hidden = true;\n' },
    {
      [V2_SOURCE_CLOSURE_ENTRIES[0]]: (text) =>
        `import '${pathToFileURL(join(root, hiddenUrl)).href}';\n${text}`,
    },
  );
  expect(uncoveredLocalDependencies(urlReader)).toEqual([hiddenUrl]);
  // The shipped tree itself carries no such dependency.
  expect(uncoveredLocalDependencies()).toEqual([]);
});

it('carries a dependency that only the import options name', () => {
  // `import(specifier, options)` evaluates its options argument when the call is
  // made, so a nested import inside the options loads a module before the outer
  // import is even resolved. That module belongs to the closure, and the build
  // gate has to name it by its exact path - if the options walker were removed
  // the nested edge would disappear, the closure would no longer carry the file,
  // and this test would fail.
  const nested = 'src/host/agent-driven/nested-options-dependency.ts';
  const reader = readerWith(
    { [nested]: 'export const hidden = true;\n' },
    {
      [V2_SOURCE_CLOSURE_ENTRIES[0]]: (text) =>
        `import('./research-template-v2-schema.js', { with: { type: import('./nested-options-dependency.js') } });\n${text}`,
    },
  );
  // The gate reads exactly this set, so the path has to be the precise one.
  expect(uncoveredLocalDependencies(reader)).toEqual([nested]);
  expect(v2SourceClosure(reader)).toContain(nested);
  // The shipped tree itself carries no such dependency.
  expect(uncoveredLocalDependencies()).toEqual([]);
});

it('fails closed on a file it cannot read and on an import form it does not know', () => {
  // A file the parser cannot read is refused, not guessed at.
  expect(() => localImportEdges('const x = ;')).toThrow(/V2_SOURCE_IMPORT_PARSE/);
  // TypeScript-only import forms have no ESM runtime equivalent, so the scanner
  // refuses them instead of pretending the module is not loaded.
  expect(() => localImportEdges("import x = require('./a.js');")).toThrow(
    /V2_SOURCE_IMPORT_UNSUPPORTED:.*:import-equals/,
  );
  expect(() => localImportEdges('export = 1;')).toThrow(
    /V2_SOURCE_IMPORT_UNSUPPORTED:.*:export-assignment/,
  );
  // `export default` is ordinary JavaScript and has an ESM runtime equivalent, so
  // only the TypeScript-only `export =` is refused. A default export that carries
  // an import is still an import.
  expect(localImportEdges('export default 1;')).toEqual([]);
  expect(localImportEdges("export default import('./nested.js');")).toEqual([
    { specifier: './nested.js', typeOnly: false },
  ]);
  // A module specifier that is not a string names no file: the scanner refuses it
  // instead of producing an edge with no name that is filtered away later.
  expect(() => localImportEdges('import x from 123;')).toThrow(
    /V2_SOURCE_IMPORT_UNSUPPORTED:.*:import-specifier/,
  );
  expect(() => localImportEdges('export * from 123;')).toThrow(
    /V2_SOURCE_IMPORT_UNSUPPORTED:.*:export-specifier/,
  );
  // A static module specifier has to be a string literal. A no-substitution
  // template literal is not one - static ESM does not accept it - so the scanner
  // refuses it instead of naming an edge the runtime cannot load.
  expect(() => localImportEdges('import x from `./a.js`;')).toThrow(
    /V2_SOURCE_IMPORT_UNSUPPORTED:.*:import-specifier/,
  );
  expect(() => localImportEdges('export * from `./a.js`;')).toThrow(
    /V2_SOURCE_IMPORT_UNSUPPORTED:.*:export-specifier/,
  );
  // A dynamic import is a different rule: there the specifier is an ordinary
  // expression, so a template literal evaluates to a string and names a file.
  expect(localImportEdges('import(`./a.js`);')).toEqual([
    { specifier: './a.js', typeOnly: false },
  ]);
  // A dynamic import whose target is not a literal cannot be resolved to a file.
  expect(() => localImportEdges("const p = './a.js'; import(p);")).toThrow(
    /V2_SOURCE_IMPORT_UNSUPPORTED:.*:dynamic-import/,
  );
  // A bare require() is a load the scanner cannot resolve either.
  expect(() => localImportEdges("require('./a.js');")).toThrow(
    /V2_SOURCE_IMPORT_UNSUPPORTED:.*:require-call/,
  );
});

it('erases the retained member on the shipped path, and still hashes it', () => {
  const RETAINED = 'src/contracts/agent-driven-types.ts';
  // Every edge into the retained member from the covered set is type-only.
  const edgesIntoRetained = V2_SOURCE_IMPLEMENTATION_PATHS.flatMap((path) =>
    // The path is part of the contract: the scanner picks the script kind from the
    // file extension, so a covered .json or .mjs file is parsed as itself.
    localImportEdges(fileSystemV2SourceReader.read(path)!, path)
      .filter((edge) => edge.specifier.includes('agent-driven-types'))
      .map((edge) => ({ path, edge })),
  );
  expect(edgesIntoRetained.length).toBeGreaterThan(0);
  expect(edgesIntoRetained.every(({ edge }) => edge.typeOnly)).toBe(true);
  // The TypeScript toolchain erases those imports, so the shipped transform never
  // loads the module: the covered set is a superset of what runs.
  const source = fileSystemV2SourceReader.read('src/contracts/title-candidate-contract.ts')!;
  const emitted = transpileModule(source, {
    compilerOptions: { module: ModuleKind.ESNext, target: ScriptTarget.ES2022 },
  }).outputText;
  expect(emitted).not.toContain('agent-driven-types');
  // The bytes are hashed all the same: a change to the retained member invalidates
  // the pin, which is the safe direction.
  const identity = computeV2SourceIdentity();
  const retained = identity.files.find((file) => file.path === RETAINED);
  expect(retained?.role).toBe('implementation');
  const reader = readerOver({ [RETAINED]: (text) => `// retained mutation\n${text}` });
  expect(computeV2SourceIdentity(reader).digest).not.toBe(V2_SOURCE_IDENTITY_DIGEST);
});

it('changes the identity when any covered dependency changes', () => {
  for (const path of V2_SOURCE_IMPLEMENTATION_PATHS) {
    const reader = readerOver({ [path]: (text) => `// identity mutation\n${text}` });
    expect(computeV2SourceIdentity(reader).digest, path).not.toBe(V2_SOURCE_IDENTITY_DIGEST);
    expect(() => verifyV2SourceIdentity(reader), path).toThrow(/V2_SOURCE_IDENTITY_DRIFT/);
  }
}, 300_000);

it('pins every value the migration writes outside the identity', () => {
  // The identity covers the implementation; what the receipt names besides the
  // identity is checked here against the immutable historical receipt and the frozen
  // constants, so no value of the receipt is free.
  const dir = mkdtempSync(join(tmpdir(), 'narralens-research-v2-boundary-'));
  const path = join(dir, 'host.sqlite');
  const store = new RevisionStore(path);
  try {
    researchV1Database(store, path);
    store.compose((db) =>
      migrateResearchTemplateV2Schema(db, path, agentSchemaMigrationSource(), agentSchemaReceiptDdl()),
    );
    const receipt = store.compose((db) =>
      db.prepare('SELECT * FROM research_template_v2_schema_receipt').get(),
    ) as Record<string, unknown>;
    const historical = store.compose((db) =>
      db.prepare('SELECT * FROM research_template_schema_receipt').get(),
    ) as Record<string, unknown>;
    // The fingerprint the chain reconstructs is the one the immutable receipt holds.
    expect(receipt.from_fingerprint).toBe(historical.to_fingerprint);
    // The live fingerprint and the target schema are frozen constants.
    expect(receipt.to_fingerprint).toBe(
      'b620b4cf7ea3b68dd61678a38a874a4c887fe5403c2606c6d2aea4749b5c0911',
    );
    expect(receipt.target_schema_sha256).toBe(
      '2fb3a15b2f19dad23d3d461a36b18c3c7090e5d510912740fcc6d121b8307e47',
    );
    // The parent digest is recomputed from the immutable receipt, not from the code.
    const tuple = [
      'id',
      'from_fingerprint',
      'to_fingerprint',
      'target_schema_sha256',
      'ancestor_sha256',
      'backup_path',
      'backup_sha256',
    ].map((column) => historical[column] as string);
    expect(receipt.parent_receipt_sha256).toBe(canonicalDigest(tuple));
    // And the identity itself is the value the receipt names.
    expect(receipt.migration_sha256).toBe(V2_SOURCE_IDENTITY_DIGEST);
  } finally {
    store.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

it('passes the build gate that packages the shipped code path', () => {
  // The gate is the same command `pnpm build` runs before it bundles anything.
  const output = execFileSync(
    process.execPath,
    ['--import', 'tsx', 'tools/build-research-v2-source-identity.ts', '--check'],
    { encoding: 'utf8' },
  );
  expect(output).toContain(V2_SOURCE_IDENTITY_DIGEST);
});

it('keeps the reviewed receipt DDL bytes frozen', () => {
  // The identity changed; the reviewed DDL did not. These are the bytes the
  // independent review accepted, and they are still the bytes that execute.
  const source = researchTemplateV2Source();
  expect(sha(source.receiptDdl)).toBe(
    'f221996927fc49e051381f7ad4cf6115c55eec4d93884d99231c6ef062bd272a',
  );
  expect(sha(source.tableDdl)).toBe(
    '7d25e900e4c119404b1c33e88df9b21827395a8d623da2e1aca129df57c8a4a7',
  );
});

it('publishes the identity this release moved on from, from an immutable copy that is verified', () => {
  // The published set carries the identity this tree moved on from, and the manifest
  // that describes it is the immutable copy of the published document — not a list of
  // digests that was widened.
  const published = publishedHistoricalV2SourceIdentities();
  const entry = published.find(
    (candidate) => candidate.digest === V2_PUBLISHED_CURRENT_IDENTITY_DIGEST,
  );
  expect(entry).toBeDefined();
  expect(entry!.manifest.identity_sha256).toBe(V2_PUBLISHED_CURRENT_IDENTITY_DIGEST);
  expect(entry!.manifest.files).toHaveLength(77);
  // The copy on disk is the document the entry was read from, byte for byte.
  const copy = fileSystemV2SourceReader.read(V2_PUBLISHED_CURRENT_IDENTITY_MANIFEST_PATH)!;
  expect(sha(copy)).toBe(V2_PUBLISHED_CURRENT_IDENTITY_MANIFEST_SHA256);
  const body = {
    format: entry!.manifest.format,
    version: entry!.manifest.version,
    closure: entry!.manifest.closure,
    files: entry!.manifest.files,
  };
  expect(`${JSON.stringify({ ...body, identity_sha256: entry!.manifest.identity_sha256 }, null, 2)}\n`)
    .toBe(copy);
  // A copy that was edited is not the published document and is refused.
  expect(() => publishedHistoricalV2SourceIdentities(readerOver({
    [V2_PUBLISHED_CURRENT_IDENTITY_MANIFEST_PATH]: (text) =>
      text.replace('"version": 4', '"version": 5'),
  }))).toThrow(/V2_PUBLISHED_CURRENT_IDENTITY_MANIFEST_DRIFT/);
  // And a copy that is not there is refused as well.
  expect(() => publishedHistoricalV2SourceIdentities(readerOver({
    [V2_PUBLISHED_CURRENT_IDENTITY_MANIFEST_PATH]: () => null,
  }))).toThrow(/V2_PUBLISHED_CURRENT_IDENTITY_MANIFEST_ABSENT/);
  // The current pin is the tree's own, and it is not one of the published histories.
  expect(V2_SOURCE_IDENTITY_DIGEST).not.toBe(V2_PUBLISHED_CURRENT_IDENTITY_DIGEST);
  expect(isPublishedV2SourceIdentity(V2_SOURCE_IDENTITY_DIGEST)).toBe(true);
  expect(isPublishedV2SourceIdentity('f'.repeat(64))).toBe(false);
});

it.each(['ee6cd04f', 'b3c65b43'])('refuses missing or altered release manifest %s', (prefix) => {
  const path = `contracts/agent-driven-a.v2.source-manifest.${prefix}.json`;
  expect(() => publishedHistoricalV2SourceIdentities(readerOver({
    [path]: () => null,
  }))).toThrow(/V2_PUBLISHED_CURRENT_IDENTITY_MANIFEST_ABSENT/);
  expect(() => publishedHistoricalV2SourceIdentities(readerOver({
    [path]: (text) => text + ' ',
  }))).toThrow(/V2_PUBLISHED_CURRENT_IDENTITY_MANIFEST_DRIFT/);
});
