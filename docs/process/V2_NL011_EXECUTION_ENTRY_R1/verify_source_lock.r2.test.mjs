#!/usr/bin/env node
/**
 * NL-011 · 执行来源模板验证器 **R2** 的离线场景测试
 *
 * 覆盖两批：
 *   (A) 闭包独审 R1 已通过的 15 条基线（此处逐条重跑，确认 R2 没有把它们改坏）；
 *   (B) 独审指出的**四项修订**各自的失败路径：
 *       MAJOR-1 `--template` 缺省 / 缺值 / 错位 ⇒ 用法错误 exit 2，绝不静默降级判绿；
 *       MINOR-1 边集为空 ⇒ 拒；
 *       MINOR-2 模板的清单路径**从模板所在目录解析**并核对**完整实际路径**（同名异目录即拒）；
 *       MINOR-3 POSIX 下 Windows 盘符形式与 UNC 形式的来源行 ⇒ `PATH_ESCAPE`（不是「缺文件」）。
 *
 * 它**不读真实仓库、不启动 Host、不渲染、不写任何仓库位置**；临时目录用完即删。
 *
 * 运行：`node verify_source_lock.r2.test.mjs`   （退出码 0 = 全部场景符合预期）
 */

import { createHash } from "node:crypto";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, symlinkSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import assert from "node:assert/strict";
import { main, manifestContentDigest, pathEscapes, normalizeRelativePath } from "./verify_source_lock.r2.mjs";

const sha256 = (text) => createHash("sha256").update(text).digest("hex");
const dirs = [];

function workspace() {
  const dir = mkdtempSync(join(tmpdir(), "nl011-r2-verifier-"));
  dirs.push(dir);
  return dir;
}

function write(root, rel, text) {
  const target = join(root, rel);
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, text);
  return sha256(text);
}

/** 与验证器同款的规范 JSON。 */
function canonical(value) {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map((entry) => canonical(entry)).join(",")}]`;
  const keys = Object.keys(value).sort();
  return `{${keys.map((key) => `${JSON.stringify(key)}:${canonical(value[key])}`).join(",")}}`;
}

/**
 * 造一个「同目录内的清单 + 模板 + 一个假来源根」。
 *
 * `holder` 是清单与模板所在目录；来源根另放一处，这样「同名异目录」的场景可被演练。
 */
function fixture() {
  const holder = workspace();
  const root = workspace();
  const a = write(root, "src/a.ts", "export const A = 1;\n");
  const b = write(root, "src/b.ts", "import { A } from './a.js';\nexport const B = A;\n");
  const manifest = {
    format: "test.source-lock@1",
    rows: [
      { path: "src/a.ts", sha256: a, role: "producer", provenance_class: "reviewed", verification_boundary: "static" },
      { path: "src/b.ts", sha256: b, role: "consumer", provenance_class: "reviewed", verification_boundary: "static" },
    ],
    edges: [{ consumer: "src/b.ts", producer: "src/a.ts", evidence: "from './a.js'" }],
  };
  const manifestPath = join(holder, "manifest.json");
  writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));
  const template = {
    manifest: {
      path: "manifest.json",
      sha256: sha256(readFileBytes(manifestPath)),
      content_sha256: manifestContentDigest(manifest),
    },
  };
  const templatePath = join(holder, "template.json");
  writeFileSync(templatePath, JSON.stringify(template, null, 2));
  return { holder, root, manifest, template, manifestPath, templatePath };
}

function readFileBytes(path) {
  return readFileSync(path);
}

/** 把清单与模板重新绑定到当前内容。 */
function rebind(manifest, manifestPath, template, templatePath) {
  template.manifest.content_sha256 = manifestContentDigest(manifest);
  writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));
  template.manifest.sha256 = sha256(readFileBytes(manifestPath));
  writeFileSync(templatePath, JSON.stringify(template, null, 2));
}

const results = [];
function scenario(name, fn) {
  try { fn(); results.push({ name, ok: true }); }
  catch (error) { results.push({ name, ok: false, error }); }
}

/** 直接调用验证器的 CLI，断言它的退出码。 */
function runCli(args) {
  const originalLog = console.log;
  const originalError = console.error;
  let out = "";
  let err = "";
  console.log = (...parts) => { out += parts.join(" ") + "\n"; };
  console.error = (...parts) => { err += parts.join(" ") + "\n"; };
  try {
    const code = main(args);
    return { code, out, err };
  } finally {
    console.log = originalLog;
    console.error = originalError;
  }
}

/* ------------------------------------------------ (A) R1 的 15 条基线 */

scenario("A1 success: every row matches and every edge is real", () => {
  const { holder, root, manifest, template, manifestPath, templatePath } = fixture();
  const result = runCli(["--manifest", manifestPath, "--template", templatePath, "--root", root]);
  assert.equal(result.code, 0, result.out + result.err);
  assert.match(result.out, /OK source lock verified/);
});

scenario("A2 deleted row: a locked file that is gone is refused", () => {
  const { holder, root, manifest, template, manifestPath, templatePath } = fixture();
  rmSync(join(root, "src/a.ts"));
  const result = runCli(["--manifest", manifestPath, "--template", templatePath, "--root", root]);
  assert.equal(result.code, 1);
  assert.match(result.out, /MISSING_ROW:.*src\/a\.ts/);
});

scenario("A3 added row: a row the template does not bind is refused", () => {
  const { holder, root, manifest, template, manifestPath, templatePath } = fixture();
  const extra = write(root, "src/c.ts", "export const C = 3;\n");
  manifest.rows.push({ path: "src/c.ts", sha256: extra, role: "producer", provenance_class: "reviewed", verification_boundary: "static" });
  writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));   // 落盘，但**不**重绑模板
  const result = runCli(["--manifest", manifestPath, "--template", templatePath, "--root", root]);
  assert.equal(result.code, 1);
  assert.match(result.out, /TEMPLATE_MANIFEST_CONTENT_MISMATCH/);
});

scenario("A4 added row re-bound: the row set comes from the manifest, never from a hardcoded count", () => {
  const { holder, root, manifest, template, manifestPath, templatePath } = fixture();
  const extra = write(root, "src/c.ts", "export const C = 3;\n");
  manifest.rows.push({ path: "src/c.ts", sha256: extra, role: "producer", provenance_class: "reviewed", verification_boundary: "static" });
  rebind(manifest, manifestPath, template, templatePath);
  const result = runCli(["--manifest", manifestPath, "--template", templatePath, "--root", root]);
  assert.equal(result.code, 0, result.out + result.err);
});

scenario("A5 wrong digest: a locked file whose bytes changed is refused", () => {
  const { holder, root, manifest, template, manifestPath, templatePath } = fixture();
  write(root, "src/a.ts", "export const A = 2;\n");
  const result = runCli(["--manifest", manifestPath, "--template", templatePath, "--root", root]);
  assert.equal(result.code, 1);
  assert.match(result.out, /DIGEST_MISMATCH:.*src\/a\.ts/);
});

scenario("A6 duplicate path: the same path twice is refused", () => {
  const { holder, root, manifest, template, manifestPath, templatePath } = fixture();
  manifest.rows.push({ ...manifest.rows[0] });
  rebind(manifest, manifestPath, template, templatePath);
  const result = runCli(["--manifest", manifestPath, "--template", templatePath, "--root", root]);
  assert.equal(result.code, 1);
  assert.match(result.out, /DUPLICATE_PATH:/);
});

scenario("A7 duplicate path after normalization: two spellings of one path are refused", () => {
  const { holder, root, manifest, template, manifestPath, templatePath } = fixture();
  manifest.rows.push({ ...manifest.rows[0], path: "./src/a.ts" });
  rebind(manifest, manifestPath, template, templatePath);
  const result = runCli(["--manifest", manifestPath, "--template", templatePath, "--root", root]);
  assert.equal(result.code, 1);
  assert.match(result.out, /DUPLICATE_PATH:/);
});

scenario("A8 path escape: a row outside the source root is refused", () => {
  const { holder, root, manifest, template, manifestPath, templatePath } = fixture();
  manifest.rows.push({ path: "../outside.ts", sha256: "0".repeat(64), role: "producer", provenance_class: "reviewed", verification_boundary: "static" });
  rebind(manifest, manifestPath, template, templatePath);
  const result = runCli(["--manifest", manifestPath, "--template", templatePath, "--root", root]);
  assert.equal(result.code, 1);
  assert.match(result.out, /PATH_ESCAPE:/);
});

scenario("A9 symlink escape: a row whose real path leaves the root is refused", () => {
  const { holder, root, manifest, template, manifestPath, templatePath } = fixture();
  const outside = workspace();
  writeFileSync(join(outside, "secret.ts"), "export const S = 1;\n");
  symlinkSync(join(outside, "secret.ts"), join(root, "src", "link.ts"));
  manifest.rows.push({ path: "src/link.ts", sha256: sha256("export const S = 1;\n"), role: "producer", provenance_class: "reviewed", verification_boundary: "static" });
  rebind(manifest, manifestPath, template, templatePath);
  const result = runCli(["--manifest", manifestPath, "--template", templatePath, "--root", root]);
  assert.equal(result.code, 1);
  assert.match(result.out, /PATH_ESCAPE:.*src\/link\.ts/);
});

scenario("A10 consumption relation: an edge that is not in the consumer's bytes is refused", () => {
  const { holder, root, manifest, template, manifestPath, templatePath } = fixture();
  manifest.edges.push({ consumer: "src/a.ts", producer: "src/b.ts", evidence: "from './b.js'" });
  rebind(manifest, manifestPath, template, templatePath);
  const result = runCli(["--manifest", manifestPath, "--template", templatePath, "--root", root]);
  assert.equal(result.code, 1);
  assert.match(result.out, /EDGE_NOT_FOUND:.*src\/a\.ts->src\/b\.ts/);
});

scenario("A11 missing field: a row without a digest is refused, not skipped", () => {
  const { holder, root, manifest, template, manifestPath, templatePath } = fixture();
  manifest.rows.push({ path: "src/c.ts", role: "producer", provenance_class: "reviewed", verification_boundary: "static" });
  rebind(manifest, manifestPath, template, templatePath);
  const result = runCli(["--manifest", manifestPath, "--template", templatePath, "--root", root]);
  assert.equal(result.code, 1);
  assert.match(result.out, /MALFORMED_ROW:.*sha256/);
});

scenario("A12 missing field: a template without a binding field is refused", () => {
  const { holder, root, manifest, template, manifestPath, templatePath } = fixture();
  delete template.manifest.content_sha256;
  writeFileSync(templatePath, JSON.stringify(template, null, 2));
  const result = runCli(["--manifest", manifestPath, "--template", templatePath, "--root", root]);
  assert.equal(result.code, 1);
  assert.match(result.out, /TEMPLATE_BINDING_FIELD_MISSING:content_sha256/);
});

scenario("A13 empty evidence: an edge without evidence is refused", () => {
  const { holder, root, manifest, template, manifestPath, templatePath } = fixture();
  manifest.edges.push({ consumer: "src/b.ts", producer: "src/a.ts", evidence: "" });
  rebind(manifest, manifestPath, template, templatePath);
  const result = runCli(["--manifest", manifestPath, "--template", templatePath, "--root", root]);
  assert.equal(result.code, 1);
  assert.match(result.out, /EDGE_FIELD_MISSING:.*evidence/);
});

scenario("A14 unlocked endpoint: an edge whose endpoint is not a locked row is refused", () => {
  const { holder, root, manifest, template, manifestPath, templatePath } = fixture();
  manifest.edges.push({ consumer: "src/ghost.ts", producer: "src/a.ts", evidence: "from './a.js'" });
  rebind(manifest, manifestPath, template, templatePath);
  const result = runCli(["--manifest", manifestPath, "--template", templatePath, "--root", root]);
  assert.equal(result.code, 1);
  assert.match(result.out, /EDGE_CONSUMER_NOT_LOCKED:src\/ghost\.ts/);
});

scenario("A15 empty manifest: a manifest with no rows is refused", () => {
  const { holder, root, manifest, template, manifestPath, templatePath } = fixture();
  manifest.rows = [];
  rebind(manifest, manifestPath, template, templatePath);
  const result = runCli(["--manifest", manifestPath, "--template", templatePath, "--root", root]);
  assert.equal(result.code, 1);
  assert.match(result.out, /MANIFEST_ROWS_MISSING/);
});

/* ------------------------------------------------ (B) 独审的四项修订 */

// B1 · MAJOR-1：--template 缺省 ⇒ 用法错误 exit 2，绝不静默降级判绿
scenario("B1a MAJOR-1: no --template at all is a usage error, never a silent pass", () => {
  const { root, manifestPath } = fixture();
  const result = runCli(["--manifest", manifestPath, "--root", root]);
  assert.equal(result.code, 2, result.out + result.err);
  assert.match(result.err, /template binding is MANDATORY/);
  assert.doesNotMatch(result.out, /OK source lock verified/);
});

// B1b · MAJOR-1：--template 缺值（后面直接跟下一个 flag）⇒ 同样 exit 2
scenario("B1b MAJOR-1: a --template whose value is swallowed by the next flag is a usage error", () => {
  const { root, manifestPath } = fixture();
  const result = runCli(["--manifest", manifestPath, "--template", "--root", root]);
  assert.equal(result.code, 2, result.out + result.err);
  assert.doesNotMatch(result.out, /OK source lock verified/);
});

// B1c · MAJOR-1：旧形状（28 行、边集清空）在**不传模板**时拿不到 OK
scenario("B1c MAJOR-1: the old shape (rows without edges) cannot obtain OK without a template", () => {
  const { root, manifest, manifestPath } = fixture();
  manifest.edges = [];
  writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));
  const result = runCli(["--manifest", manifestPath, "--root", root]);
  assert.equal(result.code, 2);
  assert.doesNotMatch(result.out, /OK source lock verified/);
});

// B2 · MINOR-1：边集为空即拒
scenario("B2 MINOR-1: an empty edge set is refused even with a bound template", () => {
  const { root, manifest, manifestPath, templatePath } = fixture();
  manifest.edges = [];
  writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));
  const result = runCli(["--manifest", manifestPath, "--template", templatePath, "--root", root]);
  assert.equal(result.code, 1);
  assert.match(result.out, /MANIFEST_EDGES_MISSING/);
});

// B3 · MINOR-2：同名异目录的清单副本 ⇒ 路径不符即拒（不再只比 basename）
scenario("B3 MINOR-2: a same-named manifest in another directory is refused", () => {
  const { root, manifest, manifestPath, templatePath } = fixture();
  const elsewhere = workspace();
  const copyPath = join(elsewhere, "manifest.json");
  writeFileSync(copyPath, JSON.stringify(manifest, null, 2));
  const result = runCli(["--manifest", copyPath, "--template", templatePath, "--root", root]);
  assert.equal(result.code, 1);
  assert.match(result.out, /TEMPLATE_MANIFEST_PATH_MISMATCH/);
});

// B3b · MINOR-2：模板所在目录被复制出去（清单与模板同迁）仍可解析
scenario("B3b MINOR-2: the manifest path is resolved from the template's own directory", () => {
  const { root, manifest, manifestPath, templatePath } = fixture();
  const moved = workspace();
  writeFileSync(join(moved, "manifest.json"), JSON.stringify(manifest, null, 2));
  writeFileSync(join(moved, "template.json"), JSON.stringify({
    manifest: { path: "manifest.json", sha256: sha256(readFileBytes(join(moved, "manifest.json"))), content_sha256: manifestContentDigest(manifest) },
  }, null, 2));
  const result = runCli(["--manifest", join(moved, "manifest.json"), "--template", join(moved, "template.json"), "--root", root]);
  assert.equal(result.code, 0, result.out + result.err);
});

// B4 · MINOR-3：POSIX 下的 Windows 盘符形式 ⇒ PATH_ESCAPE（不是 MISSING_ROW）
scenario("B4 MINOR-3: a Windows drive-letter row is refused as an illegal path on POSIX", () => {
  const { root, manifest, template, manifestPath, templatePath } = fixture();
  manifest.rows.push({ path: "C:\\Windows\\System32\\drivers\\etc\\hosts", sha256: "0".repeat(64), role: "producer", provenance_class: "reviewed", verification_boundary: "static" });
  rebind(manifest, manifestPath, template, templatePath);
  const result = runCli(["--manifest", manifestPath, "--template", templatePath, "--root", root]);
  assert.equal(result.code, 1);
  assert.match(result.out, /PATH_ESCAPE:/);
  assert.doesNotMatch(result.out, /MISSING_ROW:C:/);
  assert.equal(normalizeRelativePath("C:\\Windows\\x"), null);
});

// B4b · MINOR-3：UNC 形式同样被拒
scenario("B4b MINOR-3: a UNC row is refused as an illegal path on POSIX", () => {
  const { root, manifest, template, manifestPath, templatePath } = fixture();
  manifest.rows.push({ path: "\\\\server\\share\\file.ts", sha256: "0".repeat(64), role: "producer", provenance_class: "reviewed", verification_boundary: "static" });
  rebind(manifest, manifestPath, template, templatePath);
  const result = runCli(["--manifest", manifestPath, "--template", templatePath, "--root", root]);
  assert.equal(result.code, 1);
  assert.match(result.out, /PATH_ESCAPE:/);
  assert.equal(normalizeRelativePath("\\\\server\\share\\file.ts"), null);
});

for (const dir of dirs) rmSync(dir, { recursive: true, force: true });

let failed = 0;
for (const result of results) {
  if (result.ok) console.log(`ok   ${result.name}`);
  else { failed += 1; console.log(`FAIL ${result.name}\n     ${result.error?.message ?? result.error}`); }
}
console.log(`${results.length - failed}/${results.length} scenarios behaved as expected`);
process.exit(failed === 0 ? 0 : 1);
