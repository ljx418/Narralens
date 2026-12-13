import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import ts from "typescript";
import { MIGRATION_ROUTE_WHITELIST, migrationRouteGate } from "./migration-route-gate.js";

/**
 * M2.2 architecture fitness (M2.2 plan §3, §8, §11).
 *
 * Scans production source only. Tests legitimately build their own queues, journals and
 * stores, so including `tests/` here would flag correct test setup.
 */

const REPO = process.cwd();

function walk(directory: string): string[] {
  const found: string[] = [];
  for (const entry of readdirSync(directory)) {
    const full = join(directory, entry);
    if (statSync(full).isDirectory()) { if (entry !== "node_modules") found.push(...walk(full)); continue; }
    if (/\.(ts|tsx)$/u.test(entry)) found.push(full);
  }
  return found;
}

const SOURCE_FILES = walk(resolve(REPO, "src"));
const sourceOf = (file: string): string => readFileSync(file, "utf8");

/**
 * The two files that may open a database connection.
 *
 * The first owns the live instance connection. The second owns the one read-only
 * connection to a sealed backup copy, and nothing else may open either.
 */
const LIVE_CONNECTION_OWNER = resolve(REPO, "src/host/projects/revision-store.ts");
const SEALED_BACKUP_AUTHORITY = resolve(REPO, "src/host/projects/sealed-backup-authority.ts");

/**
 * The names a file binds to `node:sqlite`'s `DatabaseSync`.
 *
 * A value import binds the name it is written under, not the name it is exported as:
 * `import { DatabaseSync as BackupDatabase }` binds `BackupDatabase`, and that is exactly
 * the shape a hidden second connection takes. A type-only import binds nothing that can be
 * constructed, and a namespace import binds a namespace whose `DatabaseSync` member is a
 * constructor too.
 */
function sqliteBindings(source: string): { readonly direct: Set<string>; readonly namespaces: Set<string> } {
  const tree = ts.createSourceFile("sqlite-owner.ts", source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const direct = new Set<string>();
  const namespaces = new Set<string>();
  for (const statement of tree.statements) {
    if (!ts.isImportDeclaration(statement)) continue;
    if (!ts.isStringLiteral(statement.moduleSpecifier)) continue;
    if (statement.moduleSpecifier.text !== "node:sqlite") continue;
    if (statement.importClause?.isTypeOnly) continue;
    const bindings = statement.importClause?.namedBindings;
    if (!bindings) continue;
    if (ts.isNamespaceImport(bindings)) { namespaces.add(bindings.name.text); continue; }
    for (const element of bindings.elements) {
      if (element.isTypeOnly) continue;
      if ((element.propertyName ?? element.name).text !== "DatabaseSync") continue;
      direct.add(element.name.text);
    }
  }
  return { direct, namespaces };
}

/**
 * Every database connection the source constructs, as the text of its arguments.
 *
 * The detection resolves the imported name, so an aliased or namespaced import cannot
 * hide a connection from it. It is a pure function of the source, so the rule can be
 * exercised against synthetic sources as well as against the real tree.
 */
function databaseConnections(source: string): string[] {
  const tree = ts.createSourceFile("sqlite-owner.ts", source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const { direct, namespaces } = sqliteBindings(source);
  const found: string[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isNewExpression(node)) {
      const expression = node.expression;
      const constructsDatabase = (ts.isIdentifier(expression) && direct.has(expression.text))
        || (ts.isPropertyAccessExpression(expression) && ts.isIdentifier(expression.expression)
          && namespaces.has(expression.expression.text) && expression.name.text === "DatabaseSync");
      if (constructsDatabase) found.push((node.arguments ?? []).map((argument) => argument.getText(tree)).join(", "));
    }
    ts.forEachChild(node, visit);
  };
  visit(tree);
  return found;
}

/** Use syntax ownership, not two-space indentation or the last call-like line. */
function owningMethod(source: string, position: number): string {
  const tree = ts.createSourceFile("state-owner.ts", source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  let owner = "";
  const visit = (node: ts.Node): void => {
    if (position < node.getFullStart() || position >= node.end) return;
    if (ts.isMethodDeclaration(node)) owner = node.name.getText(tree);
    ts.forEachChild(node, visit);
  };
  visit(tree);
  return owner;
}

/** Methods of a class body, used to scope the "no forbidden member" scans. */
function classBody(source: string, className: string): string {
  const start = source.indexOf(`class ${className} `);
  if (start === -1) return "";
  let depth = 0;
  let opened = false;
  for (let index = source.indexOf("{", start); index < source.length; index += 1) {
    if (source[index] === "{") { depth += 1; opened = true; }
    if (source[index] === "}") { depth -= 1; if (opened && depth === 0) return source.slice(start, index + 1); }
  }
  return source.slice(start);
}

/**
 * The registered owners of a state write.
 *
 * Registered, not exempted. Each of these writes `UPDATE ... SET state=... WHERE
 * ... AND state=<expected>` and throws unless exactly one row changed, which is the
 * property this rule protects. `transitionFrom`, `markStale` and `quarantine` are M3.1's
 * materialization machine; `transitionBootstrap` is W2.0's asset-ledger bootstrap.
 */
const STATE_WRITE_HELPERS = ["transition", "advanceJournal", "markRecovering", "#state", "#assetImportState",
  "transitionBootstrap", "transitionFrom", "markStale", "quarantine",
  // M4B's two multi-fact transactions keep the predecessor in the UPDATE predicate
  // and roll every state/business fact back together. They are exempted *by file*, not
  // by name: exempting the name anywhere would let a method called `commitAdoption` in
  // any other file escape this rule without anyone noticing.
  // (See `STATE_WRITE_SCOPED_HELPERS` below.)
  // M3's joint recovery: carries the expected state in its WHERE clause and throws
  // unless exactly one row changed, like every other entry here.
  "resumeOrReset"];

/** The owners of a state write that are registered for ONE file only. */
const STATE_WRITE_SCOPED_HELPERS = new Map<string, string[]>([
  // M4C's two multi-fact transactions are the same shape as M4B's: the predecessor is
  // in the UPDATE predicate, exactly one row must change, and every business fact
  // rolls back with the state.
  [resolve(REPO, "src/host/projects/revision-store.ts"),
    ["commitAdoption", "abortAdoption", "commitHistoryRestore", "abortHistoryRestore",
      // The created-source commit is the same shape as the two above it: the impact row
      // moves with `state='active' AND impact_hash=?` in the predicate, exactly one row
      // must change, and the revision, the approval, the snapshot and the active commit
      // are in the same atomic boundary, so a failure rolls every fact back together.
      // It is registered for THIS FILE only, like every other entry here.
      "commitPreparedCreatedSource"]],
]);

/**
 * The offenders of rule 1 in the given sources.
 *
 * The detection is a pure function of the sources, so the rule can be exercised
 * against synthetic sources as well as against the real tree: a registration that
 * only works for the real file, or only for the real method name, is proved to be
 * wrong here rather than believed to be right.
 */
function stateWriteOffenders(files: readonly { readonly file: string; readonly text: string }[]): string[] {
  const offenders: string[] = [];
  for (const { file, text } of files) {
    for (const match of text.matchAll(/UPDATE\s+(\w+)\s+SET\s+([^;]*?)\bstate\s*=/giu)) {
      const table = match[1] ?? "";
      const assignments = match[2] ?? "";
      // Only the SET list counts: a `state='...'` in the WHERE clause is a predicate.
      if (/\bWHERE\b/iu.test(assignments)) continue;
      // The job table has its own documented transition table; rule 13 owns that one.
      if (table === "job") continue;
      // A private or four-space method is still a method; a nearby call is not its owner.
      const enclosing = owningMethod(text, match.index!);
      if (STATE_WRITE_HELPERS.includes(enclosing)) continue;
      if ((STATE_WRITE_SCOPED_HELPERS.get(file) ?? []).includes(enclosing)) continue;
      offenders.push(`${relative(REPO, file)} ${table}: ${assignments.trim().slice(0, 40)} (in ${enclosing || "<top level>"})`);
    }
  }
  return offenders;
}

describe("M2.2 fitness: one state machine, no arbitrary state writes", () => {
  it("1. every production `UPDATE ... SET state` lives in transition, advanceJournal or markRecovering", () => {
    expect(stateWriteOffenders(SOURCE_FILES.map(file => ({ file, text: sourceOf(file) })))).toEqual([]);
  });

  it("1b. a registered state-write owner is registered for its FILE, not for its name anywhere", () => {
    // The synthetic statement is the shape the rule protects: the predecessor is in
    // the predicate and exactly one row must change. Only its OWNER decides whether
    // it is allowed - and the owner is a (file, method) pair.
    const write = "this.#db.prepare(\"UPDATE impact SET state='consumed',updated_at=? WHERE impact_id=? AND state='active' AND impact_hash=?\").run(at);";
    const source = (method: string): string => `class Store{ ${method}(){ ${write} } }`;
    const revisionStore = resolve(REPO, "src/host/projects/revision-store.ts");
    const otherFile = resolve(REPO, "src/host/other-store.ts");
    // The registered owner, in its own file, is not an offender.
    expect(stateWriteOffenders([{ file: revisionStore, text: source("commitPreparedCreatedSource") }])).toEqual([]);
    // The SAME method name in ANOTHER file is still an offender: the registration is
    // scoped to the file, so a method that happens to share the name cannot escape.
    expect(stateWriteOffenders([{ file: otherFile, text: source("commitPreparedCreatedSource") }]).length).toBe(1);
    // An UNREGISTERED method in the SAME file is still an offender.
    expect(stateWriteOffenders([{ file: revisionStore, text: source("commitSomethingElse") }]).length).toBe(1);
    // The other registered owners keep their own scope.
    expect(stateWriteOffenders([{ file: revisionStore, text: source("commitAdoption") }])).toEqual([]);
    expect(stateWriteOffenders([{ file: otherFile, text: source("commitAdoption") }]).length).toBe(1);
  });

  it("13. every job state write goes through the store that owns the transition table", () => {
    const owner = "src/host/persistent-job-store.ts";
    const offenders: string[] = [];
    for (const file of SOURCE_FILES) {
      if (file.endsWith("revision-store.ts")) continue;
      if (/UPDATE\s+job\s+SET[^;]*?\bstate\s*=/iu.test(sourceOf(file))) offenders.push(relative(REPO, file));
    }
    expect(offenders).toEqual([]);
    // The statements live in the store, and the legal pairs are declared once.
    expect(sourceOf(resolve(REPO, owner))).not.toMatch(/JOB_TRANSITIONS\s*=/u);
    const defaults = sourceOf(resolve(REPO, "src/host/job-defaults.ts"));
    expect(defaults).toContain("export const JOB_TRANSITIONS");
    expect(defaults).toContain("completed_after_cancel: []");
  });

  it("2. no production DELETE on a journal row; rows are evidence, not scratch", () => {
    const offenders = SOURCE_FILES.filter((file) => /DELETE\s+FROM\s+(edit_journal|asset_import_journal|project_transaction)/iu.test(sourceOf(file)));
    expect(offenders.map((file) => relative(REPO, file))).toEqual([]);
  });

  it("3. only project_state ever changes the current revision", () => {
    // `revision_event` and `active_commit` may record a revision; none of them may own one.
    const offenders: string[] = [];
    for (const file of SOURCE_FILES) {
      const text = sourceOf(file);
      for (const match of text.matchAll(/UPDATE\s+(\w+)\s+SET\s+([\s\S]{0,80}?)\brevision\s*=\s*[^\s,)]/gu)) {
        const table = match[1]!;
        if (table === "project_state" || table === "project_transaction") continue;
        offenders.push(`${relative(REPO, file)}:${table}`);
      }
    }
    expect(offenders).toEqual([]);
    const store = sourceOf(resolve(REPO, "src/host/projects/revision-store.ts"));
    expect(store).toMatch(/UPDATE project_state SET revision=/u);
  });
});

describe("M2.2 fitness: no second actor, queue, store or timeline", () => {
  it("4. exactly one ProjectOperationQueue is constructed by the Host and injected everywhere", () => {
    const server = sourceOf(resolve(REPO, "src/host/server.ts"));
    expect((server.match(/new InMemoryProjectOperationQueue\(\)/gu) ?? []).length).toBe(1);
    expect(server).toContain("dependencies.writes?.operations ??");
    // The actor and the import service must share the instance the Host injected.
    expect(server).toContain("this.imports = dependencies.imports ?? new AssetImportService(");
  });

  it("5. no production class extends or duplicates ProjectWriteActor", () => {
    const offenders = SOURCE_FILES
      .filter((file) => !file.endsWith("project-write-actor.ts"))
      .filter((file) => /extends\s+ProjectWriteActor\b/u.test(sourceOf(file)));
    expect(offenders.map((file) => relative(REPO, file))).toEqual([]);
  });

  it("6. the revision store owns the one live connection, and the sealed backup authority owns the one read-only copy connection", () => {
    // The project database has exactly one active connection, and the revision store owns
    // it. A schema migration still has to read "what this database looked like before",
    // and that proof needs a second connection: it belongs to the sealed backup authority,
    // to exactly one file, and the authority may only open a sealed copy, read-only.
    //
    // The allowance is two named files, not a pattern, and the detection resolves the
    // imported name: an aliased import (`import { DatabaseSync as X }`) is still found.
    const offenders: string[] = [];
    for (const file of SOURCE_FILES) {
      const connections = databaseConnections(sourceOf(file));
      if (connections.length === 0) continue;
      if (file === LIVE_CONNECTION_OWNER || file === SEALED_BACKUP_AUTHORITY) continue;
      offenders.push(`${relative(REPO, file)}: ${connections.length}`);
    }
    expect(offenders).toEqual([]);

    // The live owner's one connection is the instance database, and it is writable.
    const live = databaseConnections(sourceOf(LIVE_CONNECTION_OWNER));
    expect(live).toHaveLength(1);
    expect(live[0]).not.toMatch(/readOnly/u);

    // The authority's one connection opens the sealed copy, read-only, and never the live
    // path: `sealed.path` is produced by the seal itself and cannot be the live file.
    const authority = databaseConnections(sourceOf(SEALED_BACKUP_AUTHORITY));
    expect(authority).toHaveLength(1);
    expect(authority[0]).toMatch(/^sealed\.path\s*,\s*\{\s*readOnly:\s*true\s*\}/u);
    expect(authority[0]).not.toMatch(/livePath/u);

    // The authority never writes. It may seal a copy; it may not touch the schema, the
    // rows, or anything else.
    const authoritySource = sourceOf(SEALED_BACKUP_AUTHORITY);
    expect(authoritySource).not.toMatch(/\b(INSERT|UPDATE|DELETE|ALTER|DROP|CREATE)\b/u);
    expect(authoritySource).toContain("VACUUM INTO");
  });

  it("6b. a connection hidden behind an aliased or namespaced import is still a connection", () => {
    const plain = `import { DatabaseSync } from 'node:sqlite';\nconst copy = new DatabaseSync(backup);`;
    const alias = `import { DatabaseSync as BackupDatabase } from 'node:sqlite';\nconst copy = new BackupDatabase(backup, { readOnly: true });`;
    const namespace = `import * as sqlite from 'node:sqlite';\nconst copy = new sqlite.DatabaseSync(backup);`;
    const typeOnly = `import type { DatabaseSync } from 'node:sqlite';\ndeclare const db: DatabaseSync;`;
    expect(databaseConnections(plain)).toHaveLength(1);
    expect(databaseConnections(alias)).toHaveLength(1);
    expect(databaseConnections(namespace)).toHaveLength(1);
    // A type-only import binds nothing that can be constructed.
    expect(databaseConnections(typeOnly)).toHaveLength(0);
  });

  it("6c. the migrations open no connection of their own, and verify the copy before they touch the live database", () => {
    for (const file of [resolve(REPO, "src/host/agent-driven/personal-template-schema.ts"),
      resolve(REPO, "src/host/agent-driven/research-template-schema.ts")]) {
      const source = sourceOf(file);
      // The migration modules own no connection at all: the authority does.
      expect(databaseConnections(source)).toEqual([]);
      expect(source).toContain("from '../projects/sealed-backup-authority.js'");
      // The sealed copy is verified before the transaction opens, so a refused copy leaves
      // the live database unmigrated.
      const verified = source.indexOf("verifySealedBackup(");
      const transaction = source.indexOf("BEGIN IMMEDIATE");
      expect(verified).toBeGreaterThan(-1);
      expect(transaction).toBeGreaterThan(-1);
      expect(verified).toBeLessThan(transaction);
    }
  });

  it("7. EngineProjection is still a read-only projection with no persistence", () => {
    const types = sourceOf(resolve(REPO, "src/contracts/engine-types.ts"));
    const projection = types.slice(types.indexOf("export interface EngineProjection"), types.indexOf("export interface EngineBinding"));
    expect(projection).not.toMatch(/INSERT|UPDATE|DELETE|DatabaseSync/u);
  });
});

describe("M2.2 fitness: routes that must stay closed stay unmounted", () => {
  const server = sourceOf(resolve(REPO, "src/host/server.ts"));

  it("8. /api/migration/v1 holds exactly the frozen route set, opened stage by stage", () => {
    // M3 opened two, M4A opened impact, M4B opened controlled edits, M4C opened the history
    // read model, the controlled restore and the two history translations, and M5A opened
    // the workbench read model, the two lock routes and the comparison replay. The list
    // itself lives in `migration-route-gate.ts`, so the two fitness files cannot drift.
    const gate = migrationRouteGate(server);
    expect(gate.missing).toEqual([]);
    expect(gate.unexpected).toEqual([]);
    expect(gate.actual).toEqual([...MIGRATION_ROUTE_WHITELIST]);
  });

  it("9. the M4C history routes are mounted, and the ones M4C does not own stay closed", () => {
    // This used to search for unescaped slashes against source that escapes every one, so
    // it matched nothing and passed for `materialize` even after M3 opened it. It now looks
    // for the escaped form the file actually contains.
    //
    // **M4C opened the history routes**, so "history" is no longer on the closed list. What
    // is still closed is the *raw* upstream history surface: a checkout, a merge or a
    // discard would move the source without a Narralens revision, and M4C does not mount
    // any of them.
    const escaped = (suffix: string): string =>
      `\\/api\\/migration\\/v1\\/projects\\/([A-Za-z0-9_-]+)\\/${suffix}`;
    for (const closed of ["adopt"]) {
      expect(server.includes(escaped(closed)), closed).toBe(false);
    }
    // And the opposite direction, so the check cannot be satisfied by an unrelated edit:
    // impact, the controlled edits and the M4C history routes really are mounted, spelled
    // the way the closed-route check above would find.
    expect(server.includes(escaped("impact"))).toBe(true);
    expect(server.includes(escaped("edits"))).toBe(true);
    expect(server.includes(escaped("history"))).toBe(true);
  });

  it("10. a frozen fictional operation is still a 422, not a new state", () => {
    const types = sourceOf(resolve(REPO, "src/contracts/types.ts"));
    const union = types.slice(types.indexOf("export type ApiErrorCode"), types.indexOf("export interface ApiError"));
    expect(union).toContain("UNSUPPORTED_EDIT");
    expect(union).toContain("SOURCE_CHANGED");
    expect(union).not.toMatch(/ADOPT_|MATERIALIZE_/u);
  });
});

describe("M2.2 fitness: the write gate and the store agree", () => {
  it("11. state() and the recovery gate read one predicate", () => {
    const store = sourceOf(resolve(REPO, "src/host/projects/revision-store.ts"));
    const state = store.slice(store.indexOf("  state(projectId: string"), store.indexOf("  setVisualLock("));
    // The read and the gate must go through the *same* predicate. The ignored-transaction
    // argument grew from one id to a set, because a recovery that owns several of a project's
    // rows would otherwise be blocked by its own siblings — but the rule this test protects
    // is unchanged, so the assertion follows the name rather than a literal signature.
    expect(state).toContain("this.recoveryGate(projectId, initialRevision, ignoredTransactionId");
    expect(state).not.toContain("#projectHasPending");
    // The predicate itself lives in exactly one place.
    expect((store.match(/recoveryGate\(projectId: string, initialRevision: number,/gu) ?? []).length).toBe(1);
    expect((store.match(/Boolean\(row\?\.attention\) \|\| this\.#projectHasPending\(projectId, ignored\)/gu) ?? []).length).toBe(1);
  });

  it("12. attention_reason never reaches a response as an empty string", () => {
    const store = sourceOf(resolve(REPO, "src/host/projects/revision-store.ts"));
    expect(store).toContain('return reason === "" ? "UNKNOWN" : reason;');
  });

  it("13. the coordinator owns the state machine; the actor does not", () => {
    const actor = classBody(sourceOf(resolve(REPO, "src/host/projects/project-write-actor.ts")), "ProjectWriteActor");
    expect(actor).not.toMatch(/project_transaction|transition\(|advanceJournal\(|markRecovering\(/u);
    expect(actor).not.toMatch(/\blease_owner\b|\breaper\b/u);
  });

  it("14. production edits and startup recovery are wired through the coordinator", () => {
    const server = sourceOf(resolve(REPO, "src/host/server.ts"));
    expect(server).toContain("await this.coordinator.recoverOnStart()");
    expect(server).toContain("await this.coordinator.executeEdit(projectId, result.value)");
    expect(server).not.toContain("await this.writes.execute(projectId, result.value)");
    expect(server).toContain("this.jobs.acquireLease(job.job_id");
  });
});


describe("state-write scanner ownership", () => {
  it("identifies private methods independent of indentation and ignores nearby calls", () => {
    const text = `class Bootstrap {
        private transitionBootstrap() {
            accidentalCall();
            db.prepare("UPDATE cp_a0_bootstrap_command SET state=? WHERE state=?");
        }
    }`;
    expect(owningMethod(text, text.indexOf("UPDATE"))).toBe("transitionBootstrap");
  });
  it("does not attribute a new unauthorized method to an earlier allowed helper", () => {
    const text = `class Bootstrap {
  transitionBootstrap() {}
        forbidden() { db.prepare("UPDATE fact SET state='done'"); }
    }`;
    expect(owningMethod(text, text.indexOf("UPDATE"))).toBe("forbidden");
  });
});
